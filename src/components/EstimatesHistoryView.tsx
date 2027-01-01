// ============================================================================
// CISCO AUTOMATED v2.1 - SHARED HISTORY & CLOUD DASHBOARD (FIREBASE FIRESTORE)
// Fetch-on-Demand (NO onSnapshot) with 100% Offline Local Failsafe
// Includes Shared Visibility, Manual Restriction Toggle & Access Request Workflow
// ============================================================================

import React, { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue, useEffectEvent, lazy, Suspense } from 'react';
import {
  CloudEstimateRecord,
  EstimateAccessRequest,
  deduplicateAccessRequests,
  CloudDsvRecord,
  getCloudEstimates,
  useEstimatesMirror,
  getCloudDsvs,
  deleteCloudEstimate,
  deleteCloudDsv,
  toggleEstimateRestriction,
  requestEstimateAccess,
  resolveEstimateAccessRequest,
  getEstimateVersions,
  loadEstimateVersionDetail,
  buildEstimateDocId,
  EstimateVersionSummary,
  EstimateVersionDetail,
  createVersionSelectionController,
  compareEstimateRecordsDeterministic,
  publishLocalEstimateToCloud,
} from '../modules/cloud';
const FirebaseConfigModal = lazy(() =>
  import('../modules/cloud/FirebaseConfigModal').then((m) => ({ default: m.FirebaseConfigModal }))
);
const EndCustomerReportModal = lazy(() =>
  import('./EndCustomerReportModal').then((m) => ({ default: m.EndCustomerReportModal }))
);
import { useCiscoAutomatedStore } from '../core/store';
import { canUserAccessEstimate, canWrite, isAdminRole } from '../utils/accessControl';
import { hasCompleteEstimateDetail } from '../modules/cloud/estimateDetailBlocks';
import { estimateSaveFeedback } from '../modules/cloud/estimateSaveFeedback';
import { savePipelineDeal } from '../modules/pipeline/pipelineStorage';
import { PipelineDealRecord, MESES_ANO } from '../modules/pipeline/pipelineTypes';
import { formatShortUserFirstName } from '../utils/userNameUtils';
import { useToast } from '../context/ToastContext';
import { useVirtualList } from '../hooks/useVirtualList';
import { registerVirtualTable } from '../core/telemetry/performanceTelemetry';
import {
  Search,
  RefreshCw,
  Calendar,
  Filter,
  FileSpreadsheet,
  FileCheck,
  Cloud,
  CloudRain,
  UploadCloud,
  Eye,
  Trash2,
  User,
  Building2,
  X,
  Database,
  Lock,
  Unlock,
  KeyRound,
  Bell,
  HardDrive,
  Check,
  XCircle,
  Clock,
  ArrowUpDown,
  RotateCcw,
  ExternalLink,
  Folder,
  FolderOpen,
  Layers,
  GitCompare,
  TrendingUp,
  Monitor,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatPartnerName, getUniqueFormattedPartners } from '../utils/partnerDbUtils';
import { isAppOffline } from '../core/storage/offlineModeManager';
import {
  normalizeIsoTimestamp,
  extractYearMonth,
  compareDatesUnknownLast,
  getCurrentYearMonth,
  getCurrentMonthName,
  matchesPeriodFilter,
} from '../utils/dateUtils';
import {
  searchDesktopStorage,
  DesktopSearchResult,
  openFolderInExplorer,
  isDesktopApp,
} from '../core/desktopBridge';

const isValidEstimateId = (id?: string | null): boolean => {
  if (!id) return false;
  const clean = id.trim().toUpperCase();
  return (
    clean !== '' &&
    clean !== '—' &&
    clean !== 'NA' &&
    clean !== 'N/A' &&
    clean !== 'SIN ESTIMATE' &&
    clean !== '-'
  );
};

const formatPctNumber = (val?: number, fallback: number = 0): string => {
  if (val === undefined || val === null || isNaN(val)) val = fallback;
  const num = val > 0 && val < 1 ? val * 100 : val;
  return Number.isInteger(num) ? num.toString() : num.toFixed(1);
};

const getEstimateParams = (est: CloudEstimateRecord) => {
  const m = Number(
    est.financialSummary?.params?.margenPct ?? est.financialSummary?.margenPct ?? 5.0
  );
  const i = Number(est.financialSummary?.params?.internacionPct ?? 7.0);
  const a = Number(est.financialSummary?.params?.arancelPct ?? 6.0);
  return {
    margen: formatPctNumber(m, 5),
    internacion: formatPctNumber(i, 7),
    arancel: formatPctNumber(a, 6),
  };
};

export function EstimatesHistoryView() {
  const { loadCloudEstimateIntoStore, currentUser } = useCiscoAutomatedStore();

  // Active Tab: 'estimates' | 'dsv' | 'desktop'
  const [activeTab, setActiveTab] = useState<'estimates' | 'dsv' | 'desktop'>('estimates');
  const [visibleDsvCount, setVisibleDsvCount] = useState<number>(50);
  const [desktopResults, setDesktopResults] = useState<DesktopSearchResult[]>([]);
  const [isSearchingDesktop, setIsSearchingDesktop] = useState(false);

  // Instant 0ms Cloud Estimates Mirror via React 19 Concurrent External Store
  const estimates = useEstimatesMirror();
  const [dsvRecords, setDsvRecords] = useState<CloudDsvRecord[]>([]);

  // Existing + Enhanced Filter States
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearchTerm = useDeferredValue(searchTerm);

  const handleSearchDesktop = async (query: string = searchTerm) => {
    setIsSearchingDesktop(true);
    try {
      const results = await searchDesktopStorage(query);
      setDesktopResults(results);
    } catch (err) {
      console.warn('Error buscando en disco:', err);
    } finally {
      setIsSearchingDesktop(false);
    }
  };
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentYearMonth());
  const [selectedCreator, setSelectedCreator] = useState<string>('all');
  const [selectedPartner, setSelectedPartner] = useState<string>('all');
  const [visibilityFilter, setVisibilityFilter] = useState<
    'all' | 'public' | 'restricted' | 'local_only' | 'pending_requests'
  >('all');
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>(
    'date_desc'
  );

  // Table Density & Visual Zoom States (Auto-Fit across resolutions without changing browser zoom)
  const [tableDensity, setTableDensity] = useState<'auto' | 'compact' | 'normal'>(() => {
    try {
      const saved = localStorage.getItem('cisco_estimates_history_density');
      if (saved === 'auto' || saved === 'compact' || saved === 'normal') return saved;
    } catch {}
    return 'auto';
  });

  const [tableZoom, setTableZoom] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('cisco_estimates_history_zoom');
      if (saved) {
        const val = parseInt(saved, 10);
        if (val >= 75 && val <= 115) return val;
      }
    } catch {}
    return 100;
  });

  const handleSetTableDensity = (density: 'auto' | 'compact' | 'normal') => {
    setTableDensity(density);
    try {
      localStorage.setItem('cisco_estimates_history_density', density);
    } catch {}
  };

  const handleSetTableZoom = (zoomVal: number) => {
    const clamped = Math.max(75, Math.min(115, zoomVal));
    setTableZoom(clamped);
    try {
      localStorage.setItem('cisco_estimates_history_zoom', String(clamped));
    } catch {}
  };

  const headPaddingClass = useMemo(() => {
    if (tableDensity === 'compact') return 'px-1.5 py-2 text-[10px]';
    if (tableDensity === 'normal') return 'px-4 py-3.5 text-xs';
    return 'px-2 py-2.5 2xl:px-3 2xl:py-3 text-[10.5px] 2xl:text-[11px]';
  }, [tableDensity]);

  const cellPaddingClass = useMemo(() => {
    if (tableDensity === 'compact') return 'px-1.5 py-1.5';
    if (tableDensity === 'normal') return 'px-3.5 py-3';
    return 'px-2 py-2 2xl:px-2.5 2xl:py-2.5';
  }, [tableDensity]);

  // Pagination & Cache State (Item 3)
  const PAGE_SIZE = 50;
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);
  const [isFromCacheOnly, setIsFromCacheOnly] = useState<boolean>(() => isAppOffline());

  // UI state
  const [isLoading, setIsLoading] = useState(false);
  const { showToast } = useToast();
  const notifyToastInEffect = useEffectEvent((msg: string, type: 'success' | 'error' | 'info' | 'warning' = 'info') => {
    showToast(msg, type);
  });
  const [cloudStatusNote, setCloudStatusNote] = useState<string | null>(null);
  const [requestingAccessKeys, setRequestingAccessKeys] = useState<Set<string>>(new Set());

  // Detail & Permission Management Modals
  const [selectedEstimateDetail, setSelectedEstimateDetail] =
    useState<CloudEstimateRecord | null>(null);
  const [selectedDsvDetail, setSelectedDsvDetail] = useState<CloudDsvRecord | null>(null);
  const [permissionsModalEstimate, setPermissionsModalEstimate] =
    useState<CloudEstimateRecord | null>(null);
  const [isFirebaseModalOpen, setIsFirebaseModalOpen] = useState(false);
  const [isEndCustomerReportOpen, setIsEndCustomerReportOpen] = useState(false);

  const accessibleEstimatesForReport = useMemo(
    () => estimates.filter((e) => canUserAccessEstimate(e, currentUser)),
    [estimates, currentUser]
  );

  // Version Selection & Concurrency Controller for selectedEstimateDetail (Item 2)
  const versionControllerRef = useRef(createVersionSelectionController());
  const [selectedVersionTag, setSelectedVersionTag] = useState<string | null>(null);
  const [estimateVersions, setEstimateVersions] = useState<EstimateVersionSummary[]>([]);
  const [isLoadingVersionDetail, setIsLoadingVersionDetail] = useState(false);
  const [activeVersionDetail, setActiveVersionDetail] = useState<EstimateVersionDetail | null>(null);
  const [showVersionComparison, setShowVersionComparison] = useState(false);

  // Invalidate any in-flight version requests on component unmount
  useEffect(() => {
    const controller = versionControllerRef.current;
    return () => {
      controller.invalidate();
    };
  }, []);

  // Sync versions whenever selectedEstimateDetail changes (invalidating previous in-flight requests)
  useEffect(() => {
    versionControllerRef.current.invalidate();
    setIsLoadingVersionDetail(false);

    if (!selectedEstimateDetail) {
      setSelectedVersionTag(null);
      setEstimateVersions([]);
      setActiveVersionDetail(null);
      setShowVersionComparison(false);
      return;
    }

    const estimateKey = selectedEstimateDetail.id || selectedEstimateDetail.estimateId;
    const initialTag =
      selectedEstimateDetail.activeVersionTag ||
      (selectedEstimateDetail.activeVersion === 0
        ? 'v0_RAW'
        : `v${selectedEstimateDetail.activeVersion || 1}`);
    setSelectedVersionTag(initialTag);
    setActiveVersionDetail(null);

    // Initial local summaries if present
    if (selectedEstimateDetail.versionsSummary && selectedEstimateDetail.versionsSummary.length > 0) {
      setEstimateVersions(selectedEstimateDetail.versionsSummary);
    }

    // Fetch versions from subcollection on demand with cancellation guard
    const controller = versionControllerRef.current;
    let isCancelled = false;
    if (selectedEstimateDetail.detailManifest || !hasCompleteEstimateDetail(selectedEstimateDetail)) {
      const ticket = controller.beginRequest(estimateKey, initialTag);
      setIsLoadingVersionDetail(true);
      void loadEstimateVersionDetail(estimateKey, initialTag)
        .then((res) => {
          if (isCancelled || !controller.isCurrentRequest(ticket)) return;
          if (res.success && res.data && (!selectedEstimateDetail.detailManifest ||
              res.data.detailGeneration === selectedEstimateDetail.detailManifest.generation)) setActiveVersionDetail(res.data);
          else notifyToastInEffect(res.error ?? 'No se pudo recuperar el detalle completo de la versión.', 'error');
        })
        .catch(() => {
          if (isCancelled || !controller.isCurrentRequest(ticket)) return;
          notifyToastInEffect('Error de red al recuperar el detalle completo de la versión.', 'error');
        })
        .finally(() => {
          if (isCancelled || !controller.isCurrentRequest(ticket)) return;
          setIsLoadingVersionDetail(false);
        });
    }
    getEstimateVersions(estimateKey).then((res) => {
      if (!isCancelled && res.success && res.data && res.data.length > 0) {
        setEstimateVersions(res.data);
      }
    });

    return () => {
      isCancelled = true;
      controller.invalidate();
    };
  }, [selectedEstimateDetail]);

  const handleSelectVersionTag = async (tag: string) => {
    if (!selectedEstimateDetail) return;
    const estimateKey = selectedEstimateDetail.id || selectedEstimateDetail.estimateId;
    const ticket = versionControllerRef.current.beginRequest(estimateKey, tag);

    setSelectedVersionTag(tag);
    setActiveVersionDetail(null);
    setIsLoadingVersionDetail(true);

    try {
      const res = await loadEstimateVersionDetail(estimateKey, tag);
      // Only the current active request ticket may update state, error, or loading flag
      if (!versionControllerRef.current.isCurrentRequest(ticket)) {
        return;
      }
      if (res.success && res.data) {
        setActiveVersionDetail(res.data);
      } else {
        showToast(res.error || 'No se pudo cargar la versión', 'error');
      }
    } catch (err: any) {
      if (versionControllerRef.current.isCurrentRequest(ticket)) {
        console.warn('Error cargando versión:', err);
      }
    } finally {
      if (versionControllerRef.current.isCurrentRequest(ticket)) {
        setIsLoadingVersionDetail(false);
      }
    }
  };

  const effectiveVersionList: EstimateVersionSummary[] = useMemo(() => {
    if (!selectedEstimateDetail) return [];
    if (estimateVersions.length > 0) return estimateVersions;
    if (selectedEstimateDetail.versionsSummary && selectedEstimateDetail.versionsSummary.length > 0) {
      return selectedEstimateDetail.versionsSummary;
    }
    const actVer = selectedEstimateDetail.activeVersion ?? 1;
    const baseV0 = Number(
      selectedEstimateDetail.baselineV0Amount ??
        selectedEstimateDetail.financialSummary?.totalNetCisco ??
        0
    );
    const curr = Number(
      selectedEstimateDetail.currentAmount ??
        selectedEstimateDetail.financialSummary?.totalCotizadoIntcomex ??
        baseV0
    );
    const list: EstimateVersionSummary[] = [
      {
        versionNumber: 0,
        versionTag: 'v0_RAW',
        type: 'ORIGINAL_RAW',
        totalAmount: baseV0,
        netCiscoTotal: baseV0,
        marginPct: 0,
        itemsCount: selectedEstimateDetail.itemsCount || (selectedEstimateDetail.items || []).length,
        createdAt: selectedEstimateDetail.createdAt,
      },
    ];
    if (actVer > 0) {
      list.push({
        versionNumber: actVer,
        versionTag: selectedEstimateDetail.activeVersionTag || `v${actVer}`,
        type: 'EDITED',
        totalAmount: curr,
        netCiscoTotal: baseV0,
        marginPct: selectedEstimateDetail.financialSummary?.margenPct ?? 5.0,
        itemsCount: selectedEstimateDetail.itemsCount || (selectedEstimateDetail.items || []).length,
        createdAt: selectedEstimateDetail.createdAt,
      });
    }
    return list;
  }, [selectedEstimateDetail, estimateVersions]);


  // Access evaluation helper for any Estimate row
  const evaluateAccess = useCallback((est: CloudEstimateRecord) => {
    const myUsername = (currentUser?.username || '').trim().toLowerCase();
    const creatorUsername = (est.creator?.username || '').trim().toLowerCase();
    const isOwner = Boolean(myUsername && creatorUsername && myUsername === creatorUsername);
    const isAdmin = isAdminRole(currentUser);
    const isAllowed = Boolean(
      myUsername &&
        (est.allowedUsers || []).some((u) => String(u || '').trim().toLowerCase() === myUsername)
    );
    const canManagePrivacy = (isOwner || isAdmin) && canWrite(currentUser);
    const hasAccess = canUserAccessEstimate(est, currentUser);

    const sanitizedRequests = deduplicateAccessRequests(est.accessRequests);
    const myRequest: EstimateAccessRequest | undefined = sanitizedRequests.find(
      (r) => (r.username || '').trim().toLowerCase() === myUsername
    );
    const pendingRequests: EstimateAccessRequest[] = sanitizedRequests.filter(
      (r) => r.status === 'pending'
    );

    return {
      isOwner,
      isAdmin,
      isAllowed,
      canManagePrivacy,
      hasAccess,
      myRequest,
      pendingRequests,
    };
  }, [currentUser]);

  // Fetch on demand function using cursor-backed full history retrieval (supports >300 records)
  const fetchAllHistory = useCallback(async (isManualRefresh: boolean = false) => {
    setIsLoading(true);
    setCloudStatusNote(null);

    try {
      const [estRes, dsvRes] = await Promise.all([
        getCloudEstimates(1500, undefined, isManualRefresh),
        getCloudDsvs(500),
      ]);

      if (dsvRes.success && dsvRes.data) {
        setDsvRecords(dsvRes.data);
      }

      const estimatesFromCloud = estRes.success && !estRes.fromCacheOnly && !estRes.error;
      const dsvsFromCloud = dsvRes.success && !dsvRes.fromCacheOnly && !dsvRes.error;
      setIsFromCacheOnly(!estimatesFromCloud);
      const status = [
        !estimatesFromCloud && `Cotizaciones: ${estRes.error || 'se muestran los datos locales disponibles'}.`,
        !dsvsFromCloud && `DSV: ${dsvRes.error || 'se muestran los datos locales disponibles'}.`,
      ].filter(Boolean).join(' ');
      setCloudStatusNote(status || null);

      if (isManualRefresh) {
        showToast(status || 'Historial de cotizaciones y DSV actualizado desde la nube.', status ? 'warning' : 'success');
      }
    } catch (e: any) {
      console.error('Error fetching history:', e);
      setIsFromCacheOnly(true);
      setCloudStatusNote('Conectando a almacenamiento local');
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchAllHistory(false);
  }, [fetchAllHistory]);

  // Reset pagination slice when search or filter criteria change (without re-downloading Firestore on each keystroke)
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [searchTerm, selectedMonth, selectedCreator, selectedPartner, visibilityFilter, sortBy]);

  // Format Currency
  const fmtCurrency = (amount?: number) => {
    if (amount === undefined || amount === null || isNaN(amount)) return '$0.00';
    return (
      '$' +
      amount.toLocaleString('es-CL', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  };

  // Distinct Months for Filter (Bulletproof extractYearMonth)
  const availableMonths = useMemo(() => {
    const monthsSet = new Set<string>();
    estimates.forEach((e) => {
      if (e.createdAt) {
        const ym = extractYearMonth(e.createdAt);
        if (ym && ym.length === 7) monthsSet.add(ym);
      }
    });
    dsvRecords.forEach((d) => {
      if (d.createdAt) {
        const ym = extractYearMonth(d.createdAt);
        if (ym && ym.length === 7) monthsSet.add(ym);
      }
    });
    return Array.from(monthsSet).sort().reverse();
  }, [estimates, dsvRecords]);

  // Distinct Creators for Filter
  const availableCreators = useMemo(() => {
    const map = new Map<string, string>();
    estimates.forEach((e) => {
      const u = (e.creator?.username || '').trim();
      if (u) {
        map.set(u.toLowerCase(), formatShortUserFirstName(e.creator?.fullName || u));
      }
    });
    dsvRecords.forEach((d) => {
      const u = (d.creator?.username || '').trim();
      if (u && !map.has(u.toLowerCase())) {
        map.set(u.toLowerCase(), formatShortUserFirstName(d.creator?.fullName || u));
      }
    });
    return Array.from(map.entries()); // [usernameLower, label]
  }, [estimates, dsvRecords]);

  // Distinct Partners for Filter (Unificados con primera letra mayúscula, sin duplicar Ajj / ajj)
  const availablePartners = useMemo(() => {
    return getUniqueFormattedPartners(estimates);
  }, [estimates]);

  // Pending Access Requests directed to current user (or admin) - deduplicadas por estimate y usuario
  const actionablePendingRequests = useMemo(() => {
    const list: Array<{ est: CloudEstimateRecord; req: EstimateAccessRequest }> = [];
    const seen = new Set<string>();
    for (const est of estimates) {
      const { canManagePrivacy, pendingRequests } = evaluateAccess(est);
      if (canManagePrivacy && pendingRequests.length > 0) {
        const estKey = (est.estimateId && est.estimateId !== 'NA')
          ? est.estimateId.trim().toUpperCase()
          : (est.id || '');
        for (const req of pendingRequests) {
          const reqUser = (req.username || '').trim().toLowerCase();
          const key = `${estKey}::${reqUser}`;
          if (!seen.has(key)) {
            seen.add(key);
            list.push({ est, req });
          }
        }
      }
    }
    return list;
  }, [estimates, evaluateAccess]);

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    selectedMonth !== 'all' ||
    selectedCreator !== 'all' ||
    selectedPartner !== 'all' ||
    visibilityFilter !== 'all' ||
    sortBy !== 'date_desc';

  const handleResetFilters = () => {
    setSearchTerm('');
    setSelectedMonth('all');
    setSelectedCreator('all');
    setSelectedPartner('all');
    setVisibilityFilter('all');
    setSortBy('date_desc');
    setVisibleCount(PAGE_SIZE);
  };

  // Filtered Estimates across full history (including >300 records), sorted deterministically with ID tie-breaker
  const filteredEstimates = useMemo(() => {
    const q = deferredSearchTerm.trim().toLowerCase();
    const myUsername = (currentUser?.username || '').trim().toLowerCase();

    const filtered = estimates.filter((e) => {
      const { hasAccess } = evaluateAccess(e);
      const isStrictlyLocal = Boolean(
        e.isLocalOnly || e.storageScope === 'local_only' || e.privacyLevel === 'local_only'
      );
      if (isStrictlyLocal && !hasAccess) {
        return false;
      }
      const partnerFmt = formatPartnerName(e.partnerName);
      const matchesSearch =
        !q ||
        (e.estimateId || '').toLowerCase().includes(q) ||
        (e.partnerName || '').toLowerCase().includes(q) ||
        partnerFmt.toLowerCase().includes(q) ||
        (e.creator?.fullName || '').toLowerCase().includes(q) ||
        (e.creator?.username || '').toLowerCase().includes(q) ||
        (hasAccess &&
          ((e.dealId || '').toLowerCase().includes(q) ||
            (e.clientFinalName || '').toLowerCase().includes(q) ||
            (e.modelName || '').toLowerCase().includes(q) ||
            (e.originalFileName || '').toLowerCase().includes(q)));

      const matchesMonth =
        selectedMonth === 'all' ||
        Boolean(
          e.createdAt &&
            (extractYearMonth(e.createdAt) === selectedMonth ||
              matchesPeriodFilter(e.createdAt, selectedMonth))
        );

      const creatorUserLower = (e.creator?.username || '').trim().toLowerCase();
      const matchesCreator =
        selectedCreator === 'all' ||
        (selectedCreator === 'mine'
          ? creatorUserLower === myUsername
          : creatorUserLower === selectedCreator);

      const matchesPartner =
        selectedPartner === 'all' ||
        partnerFmt.toLowerCase() === selectedPartner.toLowerCase() ||
        (e.partnerName || '').trim().toLowerCase() === selectedPartner.toLowerCase();

      const hasPending = (e.accessRequests || []).some((r) => r.status === 'pending');
      const matchesVisibility =
        visibilityFilter === 'all' ||
        (visibilityFilter === 'public' && !e.isRestricted && !e.isLocalOnly) ||
        (visibilityFilter === 'restricted' && Boolean(e.isRestricted) && !e.isLocalOnly) ||
        (visibilityFilter === 'local_only' && Boolean(e.isLocalOnly)) ||
        (visibilityFilter === 'pending_requests' && hasPending);

      return (
        matchesSearch &&
        matchesMonth &&
        matchesCreator &&
        matchesPartner &&
        matchesVisibility
      );
    });

    return filtered.sort((a, b) => {
      if (sortBy === 'date_asc') {
        const cmp = compareDatesUnknownLast(a.createdAt, b.createdAt, 'asc');
        if (cmp !== 0) return cmp;
        return String(a.id || a.estimateId || '').localeCompare(String(b.id || b.estimateId || ''));
      }
      if (sortBy === 'amount_desc') {
        const bAmt = canUserAccessEstimate(b, currentUser) ? b.financialSummary?.totalCotizadoIntcomex || 0 : -1;
        const aAmt = canUserAccessEstimate(a, currentUser) ? a.financialSummary?.totalCotizadoIntcomex || 0 : -1;
        const diff = bAmt - aAmt;
        if (diff !== 0) return diff;
        return compareEstimateRecordsDeterministic(a, b);
      }
      if (sortBy === 'amount_asc') {
        const aAmt = canUserAccessEstimate(a, currentUser) ? a.financialSummary?.totalCotizadoIntcomex || 0 : Number.MAX_SAFE_INTEGER;
        const bAmt = canUserAccessEstimate(b, currentUser) ? b.financialSummary?.totalCotizadoIntcomex || 0 : Number.MAX_SAFE_INTEGER;
        const diff = aAmt - bAmt;
        if (diff !== 0) return diff;
        return compareEstimateRecordsDeterministic(a, b);
      }
      return compareEstimateRecordsDeterministic(a, b);
    });
  }, [
    estimates,
    deferredSearchTerm,
    selectedMonth,
    selectedCreator,
    selectedPartner,
    visibilityFilter,
    sortBy,
    currentUser,
    evaluateAccess,
  ]);

  const paginatedEstimates = useMemo(() => {
    return filteredEstimates.slice(0, visibleCount);
  }, [filteredEstimates, visibleCount]);

  const estimatesContainerRef = useRef<HTMLDivElement>(null);
  const {
    virtualItems: virtualEstimateItems,
    paddingTop: estimatesPaddingTop,
    paddingBottom: estimatesPaddingBottom,
    isVirtualActive: isEstimatesVirtualActive,
  } = useVirtualList({
    itemsCount: paginatedEstimates.length,
    estimateSize: 64,
    parentRef: estimatesContainerRef,
    minItemsToActivate: 30,
    mountKey: activeTab,
  });

  useEffect(() => {
    registerVirtualTable('estimates_history_table', isEstimatesVirtualActive);
    return () => registerVirtualTable('estimates_history_table', false);
  }, [isEstimatesVirtualActive]);

  const myPendingRequestsCount = useMemo(() => {
    const myUsername = (currentUser?.username || '').trim().toLowerCase();
    if (!myUsername) return 0;
    const seen = new Set<string>();
    let count = 0;
    for (const est of estimates) {
      const creatorUsername = (est.creator?.username || '').trim().toLowerCase();
      if (creatorUsername !== myUsername) continue;
      const estKey = (est.estimateId && est.estimateId !== 'NA')
        ? est.estimateId.trim().toUpperCase()
        : (est.id || '');
      const requests = deduplicateAccessRequests(est.accessRequests);
      for (const r of requests) {
        if (r.status === 'pending') {
          const reqUser = (r.username || '').trim().toLowerCase();
          const key = `${estKey}::${reqUser}`;
          if (!seen.has(key)) {
            seen.add(key);
            count++;
          }
        }
      }
    }
    return count;
  }, [estimates, currentUser?.username]);

  const hasMoreEstimates = visibleCount < filteredEstimates.length;

  // Filtered DSVs
  const filteredDsvs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const myUsername = (currentUser?.username || '').trim().toLowerCase();

    return dsvRecords.filter((d) => {
      const matchesSearch =
        !q ||
        (d.dealId || '').toLowerCase().includes(q) ||
        (d.soNumber || '').toLowerCase().includes(q) ||
        (d.poNumber || '').toLowerCase().includes(q) ||
        (d.resellerName || '').toLowerCase().includes(q) ||
        (d.endCustomerName || '').toLowerCase().includes(q) ||
        (d.creator?.fullName || '').toLowerCase().includes(q) ||
        (d.creator?.username || '').toLowerCase().includes(q);

      const matchesMonth =
        selectedMonth === 'all' ||
        Boolean(
          d.createdAt &&
            (extractYearMonth(d.createdAt) === selectedMonth ||
              matchesPeriodFilter(d.createdAt, selectedMonth))
        );

      const creatorUserLower = (d.creator?.username || '').trim().toLowerCase();
      const matchesCreator =
        selectedCreator === 'all' ||
        (selectedCreator === 'mine'
          ? creatorUserLower === myUsername
          : creatorUserLower === selectedCreator);

      return matchesSearch && matchesMonth && matchesCreator;
    });
  }, [dsvRecords, searchTerm, selectedMonth, selectedCreator, currentUser]);

  const handleSendToPipeline = async (est: CloudEstimateRecord) => {
    if (!canWrite(currentUser)) {
      showToast('🔒 Tu perfil tiene permisos de Solo Lectura (Viewer).', 'error');
      return;
    }
    try {
      const now = new Date();
      const currentMonth = MESES_ANO[now.getMonth()];
      const dateFormatted = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

      let sourceItems = Array.isArray(est.items) ? est.items : [];
      if (sourceItems.length === 0) {
        try {
          const docId =
            est.id && String(est.id).startsWith('est_')
              ? String(est.id)
              : buildEstimateDocId(est.estimateId, est.dealId, est.originalFileName);
          const tag = est.activeVersionTag || (est.activeVersion ? `v${est.activeVersion}` : 'v1');
          const verRes = await loadEstimateVersionDetail(docId, tag);
          if (verRes.success && Array.isArray(verRes.data?.items) && verRes.data.items.length > 0) {
            sourceItems = verRes.data.items;
          }
        } catch {}
      }

      let totalMeraki = 0;
      let totalServicios = 0;
      let totalProdSub = 0;

      for (const item of sourceItems) {
        if (item.isInfoRow) continue;
        const pn = (item.partNumber || '').trim().toUpperCase();
        const desc = (item.description || '').toLowerCase();
        const lineExt = Number(item.precioVentaExtendido) || 0;
        if (/^(?:MR|MS|MX|MV|MT|MG|CW91|LIC-ENT|LIC-SEC|LIC-MR|LIC-MS|LIC-MX)/i.test(pn) || desc.includes('meraki')) {
          totalMeraki += lineExt;
        } else if (/^(?:CON-|SVS-|CX-|SNTC)/i.test(pn) || (item.isIntangible && (desc.includes('smartnet') || desc.includes('sntc') || desc.includes('service')))) {
          totalServicios += lineExt;
        } else {
          totalProdSub += lineExt;
        }
      }

      const totalUsd = Number(
        (totalMeraki + totalServicios + totalProdSub > 0
          ? totalMeraki + totalServicios + totalProdSub
          : est.currentAmount || est.financialSummary?.totalCotizadoIntcomex || 0
        ).toFixed(2)
      );

      const deal: PipelineDealRecord = {
        id: `deal_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        fechaLevantamiento: dateFormatted,
        fechaCotizacion: dateFormatted,
        marca: 'Cisco',
        pmResponsable: currentUser?.full_name || 'Raul Cuevas',
        partner: est.partnerName || 'Partner',
        ejecutivoPartner: '',
        endUser: est.clientFinalName || 'Cliente Final',
        usd: totalUsd,
        mesCierre: currentMonth,
        mesFacturacion: '',
        porcentajeAvance: 30,
        dealId: est.dealId && est.dealId !== 'NA' ? est.dealId : '',
        productosSuscripciones: Number(totalProdSub.toFixed(2)),
        servicios: Number(totalServicios.toFixed(2)),
        meraki: Number(totalMeraki.toFixed(2)),
        am: '',
        grupoVentas: 'Enterprise',
        notas: `Vinculado desde Historial Estimates #${est.estimateId}`,
        priceProtectionExpiryDate: '',
        sourceEstimateId: est.id || est.estimateId,
        sourceEstimateVersion: est.activeVersionTag || (est.activeVersion ? `v${est.activeVersion}` : 'v1'),
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };

      await savePipelineDeal(deal);
      showToast(`📌 Cotización #${est.estimateId} vinculada al Pipeline Comercial!`, 'success');
    } catch {
      showToast('Error vinculando cotización al pipeline.', 'error');
    }
  };

  // Handle Load into Quoter (Requires Access)
  const handleLoadEstimate = (est: CloudEstimateRecord) => {
    const { hasAccess } = evaluateAccess(est);
    if (!hasAccess) {
      showToast(
        'Esta cotización está restringida. Solicita permiso al creador para cargarla.',
        'error'
      );
      return;
    }
    loadCloudEstimateIntoStore(est);
  };

  // Handle Publishing Local PC Estimate to Cloud
  const handlePublishLocalToCloud = async (est: CloudEstimateRecord) => {
    if (!est.id) return;
    setIsLoading(true);
    try {
      const res = await publishLocalEstimateToCloud(est.id, {
        isRestricted: false,
      });
      const feedback = estimateSaveFeedback(res, { version: est.activeVersionTag ?? `v${est.activeVersion ?? 1}` });
      if (feedback.kind === 'synced') {
        showToast(feedback.message, 'success');
        await fetchAllHistory(false);
      } else {
        showToast(feedback.message, 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Error inesperado al publicar', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  // Handle Manual Privacy Toggle (Restringir / Público)
  const handleToggleRestriction = async (est: CloudEstimateRecord): Promise<boolean> => {
    const { canManagePrivacy } = evaluateAccess(est);
    if (!canManagePrivacy) {
      showToast('Solo el creador o un administrador puede cambiar la privacidad.', 'error');
      return false;
    }
    const nextRestricted = !est.isRestricted;
    const docId = est.id || `est_${est.estimateId}`;

    const res = await toggleEstimateRestriction(docId, est.estimateId, nextRestricted);
    if (res.success) {
      showToast(
        nextRestricted
          ? `🔒 Cotización ${est.estimateId} marcada como Restringida (otros usuarios deberán solicitar permiso).`
          : `🔓 Cotización ${est.estimateId} marcada como Pública (visible para todos los usuarios).`,
        'success'
      );
      return true;
    }
    showToast(res.error || 'Error actualizando privacidad.', 'error');
    return false;
  };

  // Handle Requesting Permission (protección contra doble-clic y deduplicación en vuelo)
  const handleRequestAccess = async (est: CloudEstimateRecord) => {
    if (!currentUser) return;
    const estKey = (est.estimateId && est.estimateId !== 'NA')
      ? est.estimateId.trim().toUpperCase()
      : (est.id || '');
    if (requestingAccessKeys.has(estKey)) return;

    setRequestingAccessKeys((prev) => new Set(prev).add(estKey));
    try {
      const docId = est.id || `est_${est.estimateId}`;
      const res = await requestEstimateAccess(docId, est.estimateId, {
        username: currentUser.username,
        fullName: currentUser.full_name || currentUser.username,
        role: currentUser.role,
      });

      if (res.success) {
        showToast(
          `🔑 Solicitud de permiso enviada a ${est.creator?.fullName || est.creator?.username}.`,
          'success'
        );
      } else {
        showToast(res.error || 'No se pudo enviar la solicitud.', 'error');
      }
    } finally {
      setRequestingAccessKeys((prev) => {
        const next = new Set(prev);
        next.delete(estKey);
        return next;
      });
    }
  };

  // Handle Approving / Rejecting Permission Request
  const handleResolveAccess = async (
    est: CloudEstimateRecord,
    targetUsername: string,
    approve: boolean
  ) => {
    if (!currentUser) return;
    const docId = est.id || `est_${est.estimateId}`;
    const res = await resolveEstimateAccessRequest(
      docId,
      est.estimateId,
      targetUsername,
      approve,
      currentUser.username
    );

    if (res.success) {
      if (
        permissionsModalEstimate &&
        (permissionsModalEstimate.id === est.id ||
          permissionsModalEstimate.estimateId === est.estimateId)
      ) {
        setPermissionsModalEstimate({
          ...permissionsModalEstimate,
          allowedUsers: res.allowedUsers ?? permissionsModalEstimate.allowedUsers,
          accessRequests: res.accessRequests ?? permissionsModalEstimate.accessRequests,
        });
      }
      showToast(
        approve
          ? `✅ Permiso concedido a @${targetUsername} para la cotización ${est.estimateId}.`
          : `❌ Solicitud de @${targetUsername} rechazada.`,
        'success'
      );
    } else {
      showToast(res.error || 'Error al procesar solicitud.', 'error');
    }
  };

  // Handle Delete
  const handleDeleteEstimate = async (est: CloudEstimateRecord) => {
    if (!est.id) return;
    if (!canWrite(currentUser)) {
      showToast('🔒 Tu rol de Solo Lectura no puede eliminar cotizaciones.', 'error');
      return;
    }
    const me = String(currentUser?.username || '').trim().toLowerCase();
    const owner = String(est.creator?.username || '').trim().toLowerCase();
    if (!isAdminRole(currentUser) && (!me || !owner || me !== owner)) {
      showToast('🔒 Solo el propietario o un Administrador puede eliminar esta cotización.', 'error');
      return;
    }
    if (window.confirm('¿Está seguro de eliminar esta cotización del historial compartido?')) {
      const res = await deleteCloudEstimate(est.id, est.estimateId);
      if (res.success) {
        showToast('Cotización eliminada del historial.', 'success');
      } else {
        showToast(res.error || 'No se pudo eliminar la cotización en la nube.', 'error');
      }
    }
  };

  const handleDeleteDsv = async (docId?: string, creatorUsername?: string) => {
    if (!docId) return;
    if (!canWrite(currentUser)) {
      showToast('🔒 Tu rol de Solo Lectura no puede eliminar registros DSV.', 'error');
      return;
    }
    const me = String(currentUser?.username || '').trim().toLowerCase();
    const owner = String(creatorUsername || '').trim().toLowerCase();
    if (!isAdminRole(currentUser) && (!me || !owner || me !== owner)) {
      showToast('🔒 Solo el propietario o un Administrador puede eliminar este DSV.', 'error');
      return;
    }
    if (window.confirm('¿Está seguro de eliminar este registro DSV del historial compartido?')) {
      const res = await deleteCloudDsv(docId);
      if (res.success) {
        setDsvRecords((prev) => prev.filter((x) => x.id !== docId));
        showToast('Registro DSV eliminado del historial.', 'success');
      } else {
        showToast(res.error || 'No se pudo eliminar el registro DSV en la nube.', 'error');
      }
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header & Controls Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl">
        <div className="flex items-center space-x-4">
          <div className="w-12 h-12 rounded-2xl bg-cyan-600/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <Cloud className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center flex-wrap gap-2">
              <h1 className="text-xl font-black text-white tracking-tight">
                Historial Compartido & Cloud Storage
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-950 text-cyan-300 border border-cyan-700/40">
                Base Cloud
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700/40">
                Auto-Guardado al Descargar
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Las cotizaciones descargadas se sincronizan automáticamente en la nube. Visibles para todos los usuarios o con restricción manual por solicitud de permiso.
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => setIsEndCustomerReportOpen(true)}
            className="inline-flex items-center space-x-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2.5 rounded-xl shadow-lg shadow-emerald-600/25 transition-all cursor-pointer"
            title="Descargar informe Excel por Cliente Final (Cliente Final, Lo que Cotizó y Fecha)"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Informe Cliente Final (.xlsx)</span>
          </button>

          {isAdminRole(currentUser) && (
            <button
              onClick={() => setIsFirebaseModalOpen(true)}
              className="inline-flex items-center space-x-2 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 hover:border-cyan-500/40 px-3.5 py-2.5 rounded-xl transition-all cursor-pointer"
              title="Configurar credenciales de almacenamiento Cloud"
            >
              <Database className="w-4 h-4 text-cyan-400" />
              <span>Configurar Base Cloud</span>
            </button>
          )}

          <button
            onClick={() => fetchAllHistory(true)}
            disabled={isLoading}
            className="inline-flex items-center space-x-2 text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white px-4 py-2.5 rounded-xl shadow-lg shadow-cyan-600/30 transition-all cursor-pointer disabled:opacity-50"
            title="Refrescar historial desde la nube"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Actualizar Historial</span>
          </button>
        </div>
      </div>

      {/* Pending Access Requests Notification Banner (For Estimate Creator / Admin) */}
      {actionablePendingRequests.length > 0 && (
        <div className="p-4 bg-amber-950/40 border border-amber-500/40 rounded-2xl space-y-3 shadow-lg">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2 text-amber-300 font-bold text-xs">
              <Bell className="w-4 h-4 text-amber-400 animate-bounce" />
              <span>
                Tienes {actionablePendingRequests.length} solicitud(es) de permiso pendiente(s) para ver cotizaciones restringidas
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {actionablePendingRequests.map(({ est, req }, i) => (
              <div
                key={`${est.id}-${req.username}-${i}`}
                className="flex items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 px-3.5 py-2.5 rounded-xl text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-white truncate">
                    {req.fullName}{' '}
                    <span className="text-slate-400 font-mono text-[10px]">(@{req.username})</span>
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    Solicita ver:{' '}
                    <strong className="text-indigo-300 font-mono">{est.estimateId}</strong> &bull;{' '}
                    <span className="text-emerald-300">{est.clientFinalName}</span>
                  </div>
                </div>
                <div className="flex items-center space-x-1.5 shrink-0">
                  <button
                    onClick={() => handleResolveAccess(est, req.username, true)}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold cursor-pointer transition-colors"
                  >
                    <Check className="w-3 h-3" />
                    <span>Aprobar</span>
                  </button>
                  <button
                    onClick={() => handleResolveAccess(est, req.username, false)}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900 text-rose-300 border border-rose-700/40 text-[10px] font-bold cursor-pointer transition-colors"
                  >
                    <XCircle className="w-3 h-3" />
                    <span>Rechazar</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cloud / Local Status Banner */}
      {cloudStatusNote && (
        <div className="p-3.5 bg-amber-950/40 border border-amber-600/40 rounded-2xl text-amber-200 text-xs flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <CloudRain className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{cloudStatusNote}</span>
          </div>
          <span className="text-[10px] text-amber-400/80 font-mono">Failsafe Offline Activo</span>
        </div>
      )}

      {/* Tabs Bar & Comprehensive Filters */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-3xl p-4 space-y-3.5 shadow-lg">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Tab Selector (Preserved) */}
          <div className="flex items-center p-1 bg-slate-950 border border-slate-800 rounded-2xl self-start max-w-full overflow-x-auto flex-nowrap custom-scrollbar">
            <button
              onClick={() => setActiveTab('estimates')}
              className={`flex items-center space-x-2 px-5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'estimates'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Cotizaciones CCW ({estimates.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('dsv')}
              className={`flex items-center space-x-2 px-5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'dsv'
                  ? 'bg-amber-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <FileCheck className="w-4 h-4" />
              <span>Órdenes DSV ({dsvRecords.length})</span>
            </button>

            {isDesktopApp() && (
              <button
                onClick={() => {
                  setActiveTab('desktop');
                  handleSearchDesktop('');
                }}
                className={`flex items-center space-x-2 px-5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'desktop'
                    ? 'bg-cyan-600 text-white shadow-md'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Folder className="w-4 h-4" />
                <span>Disco Local / gravity_storage ({desktopResults.length})</span>
              </button>
            )}
          </div>

          {/* Search Input + Month Filter (Preserved & Expanded) */}
          <div className="flex flex-wrap items-center gap-2.5 flex-1 lg:justify-end">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Buscar por Deal, Estimate, cliente, partner, usuario, archivo..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-8 py-2 bg-slate-950 border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white cursor-pointer"
                  title="Limpiar búsqueda"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Month / Period Filter */}
            <div className="flex items-center space-x-1.5 bg-slate-950 border border-slate-700/80 rounded-xl px-3 py-2 text-xs">
              <Calendar className="w-3.5 h-3.5 text-cyan-400" />
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-transparent text-slate-200 focus:outline-none cursor-pointer"
                title="Filtrar por Mes o Periodo Comercial"
              >
                <option value={getCurrentYearMonth()} className="bg-slate-900 font-bold text-cyan-300">
                  📅 Mes Actual ({getCurrentMonthName()} {new Date().getFullYear()})
                </option>
                <option value="all" className="bg-slate-900">
                  Todos los meses (Histórico)
                </option>
                <optgroup label="── Trimestres ──" className="bg-slate-900 text-slate-400">
                  <option value="Q1" className="bg-slate-900 text-slate-200">Q1 (Ene - Mar)</option>
                  <option value="Q2" className="bg-slate-900 text-slate-200">Q2 (Abr - Jun)</option>
                  <option value="Q3" className="bg-slate-900 text-slate-200">Q3 (Jul - Sep)</option>
                  <option value="Q4" className="bg-slate-900 text-slate-200">Q4 (Oct - Dic)</option>
                </optgroup>
                <optgroup label="── Meses Registrados ──" className="bg-slate-900 text-slate-400">
                  {availableMonths.map((m) => (
                    <option key={m} value={m} className="bg-slate-900 text-slate-200">
                      {m}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
          </div>
        </div>

        {/* Second Row of Advanced Filters (Creator, Partner, Visibility/Permissions, Sort, Reset) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-800/80 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1 mr-1">
              <Filter className="w-3.5 h-3.5 text-indigo-400" />
              <span>Filtros:</span>
            </span>

            {/* Creator Filter */}
            <div className="flex items-center space-x-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5">
              <User className="w-3.5 h-3.5 text-indigo-400" />
              <select
                value={selectedCreator}
                onChange={(e) => setSelectedCreator(e.target.value)}
                className="bg-transparent text-slate-200 focus:outline-none cursor-pointer text-[11px]"
              >
                <option value="all" className="bg-slate-900">
                  Todos los usuarios
                </option>
                {currentUser && (
                  <option value="mine" className="bg-slate-900 font-bold text-cyan-300">
                    📌 Mis cotizaciones ({currentUser.username})
                  </option>
                )}
                {availableCreators.map(([usernameLower, label]) => (
                  <option key={usernameLower} value={usernameLower} className="bg-slate-900">
                    {label}
                  </option>
                ))}
              </select>
            </div>

            {/* Partner Filter (For Estimates Tab) */}
            {activeTab === 'estimates' && (
              <div className="flex items-center space-x-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5">
                <Building2 className="w-3.5 h-3.5 text-emerald-400" />
                <select
                  value={selectedPartner}
                  onChange={(e) => setSelectedPartner(e.target.value)}
                  className="bg-transparent text-slate-200 focus:outline-none cursor-pointer text-[11px]"
                >
                  <option value="all" className="bg-slate-900">
                    Todos los partners
                  </option>
                  {availablePartners.map((p) => (
                    <option key={p} value={p} className="bg-slate-900">
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Visibility / Privacy Filter (For Estimates Tab) */}
            {activeTab === 'estimates' && (
              <div className="flex items-center space-x-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5">
                <Lock className="w-3.5 h-3.5 text-amber-400" />
                <select
                  value={visibilityFilter}
                  onChange={(e) => setVisibilityFilter(e.target.value as any)}
                  className="bg-transparent text-slate-200 focus:outline-none cursor-pointer text-[11px]"
                >
                  <option value="all" className="bg-slate-900">
                    Visibilidad: Todas (Públicas y Restringidas)
                  </option>
                  <option value="public" className="bg-slate-900">
                    🔓 Solo Públicas (Acceso libre)
                  </option>
                  <option value="restricted" className="bg-slate-900">
                    🔒 Solo Restringidas (Con permiso)
                  </option>
                  <option value="local_only" className="bg-slate-900">
                    💻 Solo en este PC (Privadas)
                  </option>
                  <option value="pending_requests" className="bg-slate-900">
                    🔔 Con Solicitudes Pendientes
                  </option>
                </select>
              </div>
            )}

            {/* Sort Order (For Estimates Tab) */}
            {activeTab === 'estimates' && (
              <div className="flex items-center space-x-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5">
                <ArrowUpDown className="w-3.5 h-3.5 text-purple-400" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  className="bg-transparent text-slate-200 focus:outline-none cursor-pointer text-[11px]"
                >
                  <option value="date_desc" className="bg-slate-900">
                    Más recientes primero
                  </option>
                  <option value="date_asc" className="bg-slate-900">
                    Más antiguos primero
                  </option>
                  <option value="amount_desc" className="bg-slate-900">
                    Mayor monto cotizado
                  </option>
                  <option value="amount_asc" className="bg-slate-900">
                    Menor monto cotizado
                  </option>
                </select>
              </div>
            )}

            {hasActiveFilters && (
              <button
                onClick={handleResetFilters}
                className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 text-[11px] font-bold cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Limpiar filtros</span>
              </button>
            )}

            {/* Auto-Fit / Screen Resolution Density & Zoom Selector */}
            <div className="flex items-center space-x-1 bg-slate-950 border border-slate-800 rounded-xl px-2 py-1">
              <Monitor className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="text-[10px] text-slate-400 font-semibold mr-0.5 hidden sm:inline">Vista:</span>
              <button
                type="button"
                onClick={() => handleSetTableDensity('auto')}
                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                  tableDensity === 'auto'
                    ? 'bg-cyan-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
                title="Ajuste automático a cualquier pantalla o resolución (100% Fit sin recortar)"
              >
                Auto-Fit
              </button>
              <button
                type="button"
                onClick={() => handleSetTableDensity('compact')}
                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                  tableDensity === 'compact'
                    ? 'bg-cyan-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
                title="Vista Compacta: ideal para laptops (1366x768) o ventanas divididas"
              >
                Compacto
              </button>
              <button
                type="button"
                onClick={() => handleSetTableDensity('normal')}
                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                  tableDensity === 'normal'
                    ? 'bg-cyan-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
                title="Vista Estándar: para monitores grandes 2K o 4K"
              >
                Estándar
              </button>

              {/* Controles rápidos de Zoom de Tabla */}
              <div className="flex items-center border-l border-slate-800 pl-1.5 ml-1 space-x-1">
                <button
                  type="button"
                  onClick={() => handleSetTableZoom(tableZoom - 5)}
                  disabled={tableZoom <= 75}
                  className="p-1 text-slate-400 hover:text-cyan-300 disabled:opacity-30 cursor-pointer"
                  title="Reducir escala de tabla (-5%)"
                >
                  <ZoomOut className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleSetTableZoom(100)}
                  className="font-mono text-[9.5px] font-bold text-cyan-300 hover:underline px-0.5 cursor-pointer"
                  title="Restablecer escala al 100%"
                >
                  {tableZoom}%
                </button>
                <button
                  type="button"
                  onClick={() => handleSetTableZoom(tableZoom + 5)}
                  disabled={tableZoom >= 115}
                  className="p-1 text-slate-400 hover:text-cyan-300 disabled:opacity-30 cursor-pointer"
                  title="Aumentar escala de tabla (+5%)"
                >
                  <ZoomIn className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 text-[11px] text-slate-400 font-mono">
            {isFromCacheOnly && (
              <span
                className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-950/90 text-amber-300 border border-amber-700/50"
                title="Los resultados mostrados provienen exclusivamente de la caché local (sin conexión o nube no disponible)"
              >
                <CloudRain className="w-3 h-3 text-amber-400" />
                <span>Modo Caché Local</span>
              </span>
            )}
            <span>
              Mostrando{' '}
              <strong className="text-white">
                {activeTab === 'estimates' ? paginatedEstimates.length : filteredDsvs.length}
              </strong>{' '}
              de{' '}
              <strong className="text-cyan-300">
                {activeTab === 'estimates' ? filteredEstimates.length : filteredDsvs.length}
              </strong>{' '}
              coincidencias ({activeTab === 'estimates' ? estimates.length : dsvRecords.length} en historial)
            </span>
          </div>
        </div>
      </div>

      {/* Pending Access Requests Banner for PM/Owner */}
      {activeTab === 'estimates' && myPendingRequestsCount > 0 && (
        <div className="p-4 rounded-2xl bg-amber-950/70 border border-amber-500/50 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-300">
              <KeyRound className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="font-bold text-amber-200 text-xs">
                Tienes {myPendingRequestsCount} solicitud(es) de acceso pendiente(s) a tus cotizaciones protegidas
              </div>
              <p className="text-[11px] text-amber-300/80">
                Colegas de preventa o comercial han solicitado ver tus cotizaciones restringidas. Puedes aprobar o rechazar directamente.
              </p>
            </div>
          </div>
          <button
            onClick={() => setVisibilityFilter('pending_requests')}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition-all shadow-md cursor-pointer"
          >
            Ver Solicitudes ({myPendingRequestsCount})
          </button>
        </div>
      )}

      {/* TAB 1: ESTIMATES TABLE */}
      {activeTab === 'estimates' && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl shadow-xl overflow-hidden">
          <div
            ref={estimatesContainerRef}
            className="overflow-x-auto overflow-y-auto max-h-[750px] custom-scrollbar transition-all duration-200"
            style={tableZoom !== 100 ? { zoom: `${tableZoom}%` } : undefined}
          >
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-slate-950 border-b border-slate-800 font-bold text-slate-400 uppercase tracking-wider shadow-sm">
                  <th className={`${headPaddingClass} min-w-[145px]`}>Estimate / Deal ID</th>
                  <th className={`${headPaddingClass} min-w-[115px]`}>Creado Por</th>
                  <th className={`${headPaddingClass} min-w-[110px]`}>Partner / Reseller</th>
                  <th className={`${headPaddingClass} min-w-[100px]`}>Cliente Final</th>
                  <th className={`${headPaddingClass} text-right min-w-[90px]`}>Net Cisco</th>
                  <th className={`${headPaddingClass} text-right min-w-[100px]`}>Cotizado Intcomex</th>
                  <th className={`${headPaddingClass} text-right min-w-[85px]`}>Margen $</th>
                  <th className={`${headPaddingClass} text-center min-w-[130px]`}>Parámetros</th>
                  <th className={`${headPaddingClass} text-center min-w-[45px]`}>Ítems</th>
                  <th className={`${headPaddingClass} text-right min-w-[80px]`}>Fecha</th>
                  <th className={`${headPaddingClass} text-center min-w-[125px]`}>Acceso & Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {paginatedEstimates.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-5 py-12 text-center text-slate-500">
                      {isLoading ? (
                        <div className="flex items-center justify-center space-x-2">
                          <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
                          <span>Cargando cotizaciones desde la nube...</span>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center space-y-2">
                          <p>No se encontraron cotizaciones con los filtros actuales en el historial compartido.</p>
                          {selectedMonth !== 'all' && estimates.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedMonth('all')}
                              className="px-3 py-1 bg-cyan-950/60 border border-cyan-700/60 hover:bg-cyan-900/60 text-cyan-300 rounded-lg text-xs font-medium transition cursor-pointer"
                            >
                              Ver todo el histórico de meses ({estimates.length} cotizaciones)
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ) : (
                  <>
                    {estimatesPaddingTop > 0 && (
                      <tr aria-hidden="true" style={{ height: `${estimatesPaddingTop}px` }}>
                        <td colSpan={11} className="p-0 border-0" />
                      </tr>
                    )}
                    {virtualEstimateItems.map(({ index }) => {
                      const est = paginatedEstimates[index];
                      if (!est) return null;
                      const idx = index;
                      const {
                        isOwner,
                        isAllowed,
                        canManagePrivacy,
                        hasAccess,
                        myRequest,
                        pendingRequests,
                      } = evaluateAccess(est);

                      return (
                      <tr
                        key={est.id || idx}
                        className={`transition-colors ${
                          est.isRestricted && !hasAccess
                            ? 'bg-amber-950/10 hover:bg-amber-950/20'
                            : 'hover:bg-slate-800/40'
                        }`}
                      >
                        <td className={cellPaddingClass}>
                          <div className="flex flex-col space-y-1">
                            <div className="flex items-center space-x-1.5 flex-wrap">
                              {isValidEstimateId(est.estimateId) ? (
                                <a
                                  href={`https://apps.cisco.com/ccw/cpc/estimate/items/${encodeURIComponent(est.estimateId!.trim())}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="group inline-flex items-center gap-1 font-mono font-bold text-indigo-300 hover:text-cyan-300 transition-colors text-xs"
                                  title={`Abrir Estimate ${est.estimateId} directamente en Cisco CCW (apps.cisco.com)`}
                                >
                                  <span className="group-hover:underline underline-offset-2">{est.estimateId}</span>
                                  <ExternalLink className="w-2.5 h-2.5 text-indigo-400/80 group-hover:text-cyan-300 shrink-0 transition-colors" />
                                </a>
                              ) : (
                                <span className="font-mono font-bold text-slate-500 text-xs">
                                  {est.estimateId || '—'}
                                </span>
                              )}
                              <span
                                className={`inline-flex items-center px-1.5 py-0.2 rounded text-[8.5px] font-bold font-mono ${
                                  est.activeVersion === 0
                                    ? 'bg-slate-800 text-slate-300 border border-slate-700'
                                    : est.activeVersion === 1
                                    ? 'bg-blue-950/80 text-blue-300 border border-blue-700/50'
                                    : 'bg-purple-950/80 text-purple-300 border border-purple-700/50'
                                }`}
                                title={`Versión activa: ${est.activeVersionTag || (est.activeVersion === 0 ? 'v0_RAW' : `v${est.activeVersion ?? 1}`)}${
                                  est.versionsCount ? ` (${est.versionsCount} versiones)` : ''
                                }`}
                              >
                                {est.activeVersionTag || (est.activeVersion === 0 ? 'v0' : `v${est.activeVersion ?? 1}`)}
                              </span>
                            </div>

                            <div className="flex items-center space-x-1.5 flex-wrap">
                              {est.isLocalOnly ? (
                                <span
                                  className="inline-flex items-center space-x-0.5 px-1.5 py-0.2 rounded-full text-[8.5px] font-bold bg-purple-950/90 text-purple-300 border border-purple-700/50"
                                  title="Cotización guardada exclusivamente en el almacenamiento interno de este PC"
                                >
                                  <HardDrive className="w-2 h-2 text-purple-400" />
                                  <span>Solo PC</span>
                                </span>
                              ) : est.isRestricted ? (
                                <span
                                  className="inline-flex items-center space-x-0.5 px-1.5 py-0.2 rounded-full text-[8.5px] font-bold bg-amber-950/90 text-amber-300 border border-amber-700/50"
                                  title="Cotización con restricción manual de vista"
                                >
                                  <Lock className="w-2 h-2" />
                                  <span>Restringido</span>
                                </span>
                              ) : (
                                <span
                                  className="inline-flex items-center space-x-0.5 px-1.5 py-0.2 rounded-full text-[8.5px] font-bold bg-emerald-950/70 text-emerald-300 border border-emerald-700/40"
                                  title="Visible para todos los usuarios"
                                >
                                  <Unlock className="w-2 h-2" />
                                  <span>Público</span>
                                </span>
                              )}

                              {hasAccess && est.dealId && est.dealId !== 'NA' && (
                                <span className="text-[9.5px] text-slate-500 font-mono truncate max-w-[95px]" title={`Deal ID: ${est.dealId}`}>
                                  Deal: {est.dealId}
                                </span>
                              )}
                            </div>

                            {est.isRestricted && isAllowed && !isOwner && (
                              <div className="text-[8.5px] text-emerald-400 font-semibold">
                                ✓ Permiso aprobado
                              </div>
                            )}
                          </div>
                        </td>

                        <td className={cellPaddingClass}>
                          <div className="flex items-center space-x-1.5">
                            <div className="w-5 h-5 2xl:w-6 2xl:h-6 rounded-full bg-indigo-950 border border-indigo-700/50 flex items-center justify-center text-[9px] 2xl:text-[10px] font-bold text-indigo-300 shrink-0">
                              {formatShortUserFirstName(est.creator?.fullName || est.creator?.username).slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-white text-[11px] 2xl:text-xs truncate max-w-[85px] 2xl:max-w-[120px]" title={est.creator?.fullName || est.creator?.username || 'mskill'}>
                                {formatShortUserFirstName(est.creator?.fullName || est.creator?.username)}
                              </div>
                              <span className="text-[8px] 2xl:text-[9px] uppercase px-1 py-0.2 rounded bg-slate-800 text-slate-400 font-mono">
                                {est.creator?.role || 'PM'}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td className={`${cellPaddingClass} font-semibold text-white`}>
                          <span className="block truncate max-w-[105px] 2xl:max-w-[145px] text-[11px] 2xl:text-xs" title={formatPartnerName(est.partnerName) || 'Intcomex Chile'}>
                            {formatPartnerName(est.partnerName) || 'Intcomex Chile'}
                          </span>
                        </td>

                        <td className={`${cellPaddingClass} text-slate-300`}>
                          {hasAccess ? (
                            <span className="block truncate max-w-[95px] 2xl:max-w-[135px] text-[11px] 2xl:text-xs" title={est.clientFinalName || '—'}>
                              {est.clientFinalName || '—'}
                            </span>
                          ) : (
                            <span className="text-[9.5px] text-amber-400/80 italic">Confidencial</span>
                          )}
                        </td>

                        <td className={`${cellPaddingClass} text-right font-mono text-slate-400 whitespace-nowrap text-[11px] 2xl:text-xs`}>
                          {hasAccess ? (
                            fmtCurrency(est.financialSummary?.totalNetCisco)
                          ) : (
                            <span className="text-[9.5px] text-amber-400/80 font-sans italic">
                              🔒 Protegido
                            </span>
                          )}
                        </td>

                        <td className={`${cellPaddingClass} text-right font-mono font-bold text-emerald-400 whitespace-nowrap text-[11px] 2xl:text-xs`}>
                          {hasAccess ? (
                            fmtCurrency(est.financialSummary?.totalCotizadoIntcomex)
                          ) : (
                            <span className="text-[9.5px] text-amber-400/80 font-sans italic">
                              🔒 Solicitar permiso
                            </span>
                          )}
                        </td>

                        <td className={`${cellPaddingClass} text-right font-mono font-bold text-amber-400 whitespace-nowrap text-[11px] 2xl:text-xs`}>
                          {hasAccess ? (
                            fmtCurrency(est.financialSummary?.gananciaIntcomexUsd)
                          ) : (
                            <span className="text-[10px] text-slate-500 font-sans">—</span>
                          )}
                        </td>

                        {/* Columna PARÁMETROS: Margen, Internación y Arancel en pastilla ceñida */}
                        <td className={`${cellPaddingClass} text-center`}>
                          {hasAccess ? (
                            (() => {
                              const p = getEstimateParams(est);
                              return (
                                <div
                                  className="inline-flex items-center gap-0.5 font-mono text-[8.5px] 2xl:text-[9.5px] bg-slate-950/90 border border-slate-800/90 px-1.5 py-0.5 rounded-lg shadow-inner whitespace-nowrap"
                                  title={`Parámetros usados:\n• Margen Intcomex: ${p.margen}%\n• Internación: ${p.internacion}%\n• Arancel: ${p.arancel}%`}
                                >
                                  <span
                                    className="px-1 py-0.2 rounded bg-amber-500/15 text-amber-300 font-bold border border-amber-500/30"
                                    title={`Margen Intcomex: ${p.margen}%`}
                                  >
                                    M:{p.margen}%
                                  </span>
                                  <span
                                    className="px-1 py-0.2 rounded bg-cyan-500/15 text-cyan-300 font-semibold border border-cyan-500/30"
                                    title={`Costo Internación: ${p.internacion}%`}
                                  >
                                    Int:{p.internacion}%
                                  </span>
                                  <span
                                    className="px-1 py-0.2 rounded bg-purple-500/15 text-purple-300 font-semibold border border-purple-500/30"
                                    title={`Arancel: ${p.arancel}%`}
                                  >
                                    Ar:{p.arancel}%
                                  </span>
                                </div>
                              );
                            })()
                          ) : (
                            <span className="text-[9.5px] text-slate-500 font-sans italic">🔒 Protegido</span>
                          )}
                        </td>

                        <td className={`${cellPaddingClass} text-center font-mono text-slate-300 text-[11px] 2xl:text-xs`}>
                          {est.itemsCount || est.items?.length || 0}
                        </td>

                        <td className={`${cellPaddingClass} text-right text-[10px] 2xl:text-[11px] whitespace-nowrap`}>
                          {(() => {
                            const validIso = normalizeIsoTimestamp(est.createdAt);
                            if (!validIso) {
                              return (
                                <span className="text-[9.5px] text-slate-500 italic">
                                  —
                                </span>
                              );
                            }
                            const d = new Date(validIso);
                            return (
                              <div className="flex flex-col items-end leading-tight">
                                <span className="font-mono text-slate-300 font-semibold">
                                  {d.toLocaleDateString('es-CL')}
                                </span>
                                <span className="text-[9px] 2xl:text-[10px] text-slate-500 font-mono">
                                  {d.toLocaleTimeString('es-CL', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                            );
                          })()}
                        </td>

                        <td className={`${cellPaddingClass} text-center`}>
                          <div className="flex items-center justify-center flex-wrap gap-1">
                            {/* Main Action: Load/View if authorized, or Request Permission if restricted */}
                            {hasAccess ? (
                              <>
                                <button
                                  onClick={() => handleLoadEstimate(est)}
                                  className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] 2xl:text-[11px] font-bold shadow-sm shadow-indigo-600/20 transition-all cursor-pointer"
                                  title="Restaurar esta cotización completa en el Cotizador CCW con todas sus reglas"
                                >
                                  <UploadCloud className="w-3 h-3" />
                                  <span>Cargar</span>
                                </button>

                                <button
                                  onClick={() => setSelectedEstimateDetail(est)}
                                  className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
                                  title="Ver desglose detallado de ítems y reglas"
                                >
                                  <Eye className="w-3 h-3" />
                                </button>

                                {canWrite(currentUser) && (
                                  <button
                                    onClick={() => handleSendToPipeline(est)}
                                    className="p-1 rounded-lg bg-indigo-950/80 hover:bg-indigo-900 text-indigo-300 border border-indigo-700/50 transition-colors cursor-pointer"
                                    title="Vincular esta cotización directamente al Pipeline Comercial"
                                  >
                                    <Layers className="w-3 h-3" />
                                  </button>
                                )}
                              </>
                            ) : myRequest?.status === 'pending' ? (
                              <button
                                onClick={() => handleRequestAccess(est)}
                                disabled={requestingAccessKeys.has((est.estimateId && est.estimateId !== 'NA') ? est.estimateId.trim().toUpperCase() : (est.id || ''))}
                                className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg bg-amber-950/70 text-amber-300 border border-amber-700/50 text-[9.5px] font-bold cursor-pointer disabled:opacity-50"
                                title="Ya solicitaste permiso al creador. Haz clic para reenviar recordatorio."
                              >
                                <Clock className="w-3 h-3 text-amber-400" />
                                <span>Solicitado</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => handleRequestAccess(est)}
                                disabled={requestingAccessKeys.has((est.estimateId && est.estimateId !== 'NA') ? est.estimateId.trim().toUpperCase() : (est.id || ''))}
                                className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-bold shadow-sm shadow-amber-600/20 transition-all cursor-pointer disabled:opacity-50"
                                title={`Solicitar permiso a ${est.creator?.fullName || est.creator?.username} para ver y cargar esta cotización`}
                              >
                                <KeyRound className="w-3 h-3" />
                                <span>
                                  {myRequest?.status === 'rejected'
                                    ? 'Re-solicitar'
                                    : 'Permiso'}
                                </span>
                              </button>
                            )}

                            {/* Publish Local PC Estimate to Cloud */}
                            {est.isLocalOnly && isOwner && (
                              <button
                                onClick={() => handlePublishLocalToCloud(est)}
                                className="inline-flex items-center space-x-1 px-1.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[9.5px] font-bold shadow-sm transition-all cursor-pointer"
                                title="Subir esta cotización privada local a la nube (compartir con el equipo)"
                              >
                                <Cloud className="w-3 h-3" />
                                <span>Nube</span>
                              </button>
                            )}

                            {/* Manual Privacy Lock/Unlock Button (For Creator or Admin) */}
                            {canManagePrivacy && (
                              <button
                                onClick={() => handleToggleRestriction(est)}
                                className={`p-1 rounded-lg border transition-colors cursor-pointer ${
                                  est.isRestricted
                                    ? 'bg-amber-950/60 hover:bg-amber-900/80 text-amber-300 border-amber-700/50'
                                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                                }`}
                                title={
                                  est.isRestricted
                                    ? 'Actualmente Restringido 🔒 — Haz clic para hacerlo Público a todos'
                                    : 'Actualmente Público 🔓 — Haz clic para restringir vista y requerir permiso'
                                }
                              >
                                {est.isRestricted ? (
                                  <Lock className="w-3 h-3" />
                                ) : (
                                  <Unlock className="w-3 h-3" />
                                )}
                              </button>
                            )}

                            {/* Manage Access Requests Button (For Creator or Admin when restricted or has requests) */}
                            {canManagePrivacy &&
                              (est.isRestricted || (est.accessRequests || []).length > 0) && (
                                <button
                                  onClick={() => setPermissionsModalEstimate(est)}
                                  className={`relative p-1 rounded-lg border transition-colors cursor-pointer ${
                                    pendingRequests.length > 0
                                      ? 'bg-indigo-950/80 hover:bg-indigo-900 text-indigo-300 border-indigo-500/50'
                                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                                  }`}
                                  title="Gestionar permisos y solicitudes de acceso de usuarios"
                                >
                                  <KeyRound className="w-3 h-3" />
                                  {pendingRequests.length > 0 && (
                                    <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-amber-500 text-slate-950 text-[8px] font-black flex items-center justify-center">
                                      {pendingRequests.length}
                                    </span>
                                  )}
                                </button>
                              )}

                            {/* Delete Button (Creator or Admin) */}
                            {canManagePrivacy && (
                              <button
                                onClick={() => handleDeleteEstimate(est)}
                                className="p-1 rounded-lg bg-rose-950/30 hover:bg-rose-950/70 text-rose-400 border border-rose-800/30 transition-colors cursor-pointer"
                                title="Eliminar de la nube"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {estimatesPaddingBottom > 0 && (
                    <tr aria-hidden="true" style={{ height: `${estimatesPaddingBottom}px` }}>
                      <td colSpan={11} className="p-0 border-0" />
                    </tr>
                  )}
                </>
              )}
            </tbody>
            </table>
          </div>

          {hasMoreEstimates && (
            <div className="px-6 py-4 bg-slate-950/80 border-t border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-400 font-mono">
                Mostrando {paginatedEstimates.length} de {filteredEstimates.length} cotizaciones encontradas
              </span>
              <button
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/30 text-xs font-bold transition-all cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>
                  Cargar más cotizaciones (+
                  {Math.min(PAGE_SIZE, filteredEstimates.length - paginatedEstimates.length)})
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: DSV RECORDS TABLE */}
      {activeTab === 'dsv' && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl shadow-xl overflow-hidden">
          <div
            className="overflow-x-auto custom-scrollbar transition-all duration-200"
            style={tableZoom !== 100 ? { zoom: `${tableZoom}%` } : undefined}
          >
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-950/80 border-b border-slate-800 font-bold text-slate-400 uppercase tracking-wider">
                  <th className={`${headPaddingClass} min-w-[135px]`}>Deal ID / SO / PO</th>
                  <th className={`${headPaddingClass} min-w-[115px]`}>Creado Por</th>
                  <th className={`${headPaddingClass} min-w-[110px]`}>Partner ID / Reseller</th>
                  <th className={`${headPaddingClass} min-w-[100px]`}>Cliente Final</th>
                  <th className={`${headPaddingClass} text-right min-w-[100px]`}>Reported Net Price</th>
                  <th className={`${headPaddingClass} text-center min-w-[60px]`}>Ítems Válidos</th>
                  <th className={`${headPaddingClass} text-center min-w-[60px]`}>Descartados ($0)</th>
                  <th className={`${headPaddingClass} text-right min-w-[80px]`}>Fecha</th>
                  <th className={`${headPaddingClass} text-center min-w-[80px]`}>Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredDsvs.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-5 py-12 text-center text-slate-500">
                      {isLoading ? (
                        <div className="flex items-center justify-center space-x-2">
                          <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
                          <span>Cargando órdenes DSV desde la nube...</span>
                        </div>
                      ) : (
                        'No se encontraron órdenes DSV en el historial compartido.'
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredDsvs.slice(0, visibleDsvCount).map((dsv, idx) => (
                    <tr key={dsv.id || idx} className="hover:bg-slate-800/40 transition-colors">
                      <td className={cellPaddingClass}>
                        <div className="font-mono font-bold text-amber-300 text-xs">
                          Deal: {dsv.dealId || '—'}
                        </div>
                        <div className="text-[9.5px] text-slate-400 font-mono">
                          SO: {dsv.soNumber} | PO: {dsv.poNumber}
                        </div>
                      </td>

                      <td className={cellPaddingClass}>
                        <div className="flex items-center space-x-1.5">
                          <div className="w-5 h-5 2xl:w-6 2xl:h-6 rounded-full bg-amber-950 border border-amber-700/50 flex items-center justify-center text-[9px] 2xl:text-[10px] font-bold text-amber-300 shrink-0">
                            {formatShortUserFirstName(dsv.creator?.fullName || dsv.creator?.username).slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-white text-[11px] 2xl:text-xs truncate max-w-[85px] 2xl:max-w-[120px]" title={dsv.creator?.fullName || dsv.creator?.username || 'mskill'}>
                              {formatShortUserFirstName(dsv.creator?.fullName || dsv.creator?.username)}
                            </div>
                            <span className="text-[8px] 2xl:text-[9px] uppercase px-1 py-0.2 rounded bg-slate-800 text-slate-400 font-mono">
                              {dsv.creator?.role || 'PM'}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className={`${cellPaddingClass} font-semibold text-white`}>
                        <span className="block truncate max-w-[105px] 2xl:max-w-[145px] text-[11px] 2xl:text-xs" title={dsv.resellerName}>
                          {dsv.resellerName}
                        </span>
                        {dsv.partnerId && (
                          <div className="text-[9.5px] text-slate-500 font-mono">
                            ID: {dsv.partnerId}
                          </div>
                        )}
                      </td>

                      <td className={`${cellPaddingClass} text-slate-300`}>
                        <span className="block truncate max-w-[95px] 2xl:max-w-[135px] text-[11px] 2xl:text-xs" title={dsv.endCustomerName}>
                          {dsv.endCustomerName}
                        </span>
                      </td>

                      <td className={`${cellPaddingClass} text-right font-mono font-bold text-emerald-400 whitespace-nowrap text-[11px] 2xl:text-xs`}>
                        {fmtCurrency(dsv.financialSummary?.totalReportedNetPrice)}
                      </td>

                      <td className={`${cellPaddingClass} text-center font-mono text-emerald-300 font-bold text-[11px] 2xl:text-xs`}>
                        {dsv.financialSummary?.totalItems || dsv.items?.length || 0}
                      </td>

                      <td className={`${cellPaddingClass} text-center font-mono text-slate-500 text-[11px] 2xl:text-xs`}>
                        {dsv.financialSummary?.discardedZeroItems || 0}
                      </td>

                      <td className={`${cellPaddingClass} text-right text-[10px] 2xl:text-[11px] whitespace-nowrap`}>
                        {(() => {
                          const validIso = normalizeIsoTimestamp(dsv.createdAt);
                          const parsed = validIso ? new Date(validIso) : null;
                          if (!parsed || Number.isNaN(parsed.getTime())) return '—';
                          return (
                            <div className="flex flex-col items-end leading-tight">
                              <span className="font-mono text-slate-300 font-semibold">
                                {parsed.toLocaleDateString('es-CL')}
                              </span>
                              <span className="text-[9px] 2xl:text-[10px] text-slate-500 font-mono">
                                {parsed.toLocaleTimeString('es-CL', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                          );
                        })()}
                      </td>

                      <td className={`${cellPaddingClass} text-center`}>
                        <div className="flex items-center justify-center space-x-1">
                          <button
                            onClick={() => setSelectedDsvDetail(dsv)}
                            className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
                            title="Ver desglose DSV"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          {(isAdminRole(currentUser) ||
                            (canWrite(currentUser) &&
                              String((dsv as any).creator?.username || '').trim().toLowerCase() ===
                                String(currentUser?.username || '').trim().toLowerCase())) && (
                            <button
                              onClick={() => handleDeleteDsv(dsv.id, (dsv as any).creator?.username)}
                              className="p-1 rounded-lg bg-rose-950/30 hover:bg-rose-950/70 text-rose-400 border border-rose-800/30 transition-colors cursor-pointer"
                              title="Eliminar registro DSV de la nube"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {filteredDsvs.length > visibleDsvCount && (
            <div className="px-4 py-3 bg-slate-950/70 border border-slate-800 rounded-2xl flex items-center justify-between text-xs text-slate-400">
              <span>
                Mostrando {Math.min(visibleDsvCount, filteredDsvs.length)} de {filteredDsvs.length} registros DSV
              </span>
              <button
                type="button"
                onClick={() => setVisibleDsvCount((c) => c + 50)}
                className="px-3 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/40 text-amber-300 border border-amber-500/40 font-bold cursor-pointer"
              >
                Mostrar 50 más
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3. TAB: DISCO LOCAL (GRAVITY_STORAGE) */}
      {activeTab === 'desktop' && (
        <div className="bg-slate-900/60 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4 animate-in fade-in">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Folder className="w-4 h-4 text-cyan-400" />
                <span>Estructura de Almacenamiento Local (gravity_storage)</span>
              </h3>
              <p className="text-xs text-slate-400">
                Archivos Excel generados y organizados automáticamente en disco: gravity_storage/[Partner]/[Cliente]/[Año-Mes]/
              </p>
            </div>
            <button
              onClick={() => handleSearchDesktop(searchTerm)}
              disabled={isSearchingDesktop}
              className="px-3.5 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSearchingDesktop ? 'animate-spin' : ''}`} />
              <span>{isSearchingDesktop ? 'Buscando...' : 'Actualizar Búsqueda'}</span>
            </button>
          </div>

          {desktopResults.length === 0 ? (
            <div className="text-center py-12 bg-slate-950/60 rounded-2xl border border-slate-800/80 space-y-2">
              <FolderOpen className="w-10 h-10 text-slate-600 mx-auto" />
              <p className="text-xs text-slate-400 font-semibold">
                {searchTerm ? `No se encontraron archivos en disco para "${searchTerm}"` : 'No se encontraron archivos en gravity_storage aún.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-800">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-950 text-slate-400 font-mono text-[11px] border-b border-slate-800">
                  <tr>
                    <th className="p-3">Archivo (.xlsx)</th>
                    <th className="p-3">Partner / Distribuidor</th>
                    <th className="p-3">Cliente Final</th>
                    <th className="p-3">Carpeta / Mes</th>
                    <th className="p-3 text-right">Tamaño</th>
                    <th className="p-3 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono text-slate-300">
                  {desktopResults.map((item, idx) => (
                    <tr key={idx} className="hover:bg-slate-800/40 transition-colors">
                      <td className="p-3 font-semibold text-white">
                        <div className="flex items-center gap-2">
                          <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span className="truncate max-w-xs" title={item.filename}>{item.filename}</span>
                        </div>
                      </td>
                      <td className="p-3 text-slate-300">{item.partner || 'Intcomex'}</td>
                      <td className="p-3 text-slate-300">{item.client || 'Cliente'}</td>
                      <td className="p-3 text-slate-400 text-[11px]">
                        {item.month || item.folder || 'gravity_storage'}
                      </td>
                      <td className="p-3 text-right text-slate-400">
                        {item.size_bytes ? `${Math.round(item.size_bytes / 1024)} KB` : '—'}
                      </td>
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => openFolderInExplorer(item.folder || item.filepath)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-cyan-950 text-cyan-300 hover:border-cyan-500/50 border border-slate-700 text-[11px] font-sans font-bold transition-all cursor-pointer inline-flex items-center gap-1"
                          title="Abrir carpeta contenedora en Windows Explorer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>Abrir Carpeta</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PERMISSIONS & ACCESS MANAGEMENT MODAL */}
      {permissionsModalEstimate && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-lg flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 rounded-xl bg-amber-600/20 text-amber-400 border border-amber-500/30">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Permisos de Acceso: {permissionsModalEstimate.estimateId}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Cliente: {permissionsModalEstimate.clientFinalName} &bull; Partner:{' '}
                    <strong className="text-slate-200">
                      {formatPartnerName(permissionsModalEstimate.partnerName) || 'Intcomex Chile'}
                    </strong>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setPermissionsModalEstimate(null)}
                className="p-1.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs max-h-[70vh] overflow-y-auto custom-scrollbar">
              {/* Visibility Status Toggle */}
              <div className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
                <div>
                  <div className="font-bold text-white flex items-center gap-1.5">
                    {permissionsModalEstimate.isRestricted ? (
                      <>
                        <Lock className="w-3.5 h-3.5 text-amber-400" />
                        <span>Cotización Restringida</span>
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Cotización Pública</span>
                      </>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {permissionsModalEstimate.isRestricted
                      ? 'Visible en búsquedas, pero requiere tu aprobación para ver montos o cargarla.'
                      : 'Cualquier usuario registrado puede ver y cargar esta cotización.'}
                  </p>
                </div>
                <button
                  onClick={async () => {
                    const ok = await handleToggleRestriction(permissionsModalEstimate);
                    if (ok) {
                      setPermissionsModalEstimate((prev) =>
                        prev ? { ...prev, isRestricted: !prev.isRestricted } : null
                      );
                    }
                  }}
                  className={`px-3 py-1.5 rounded-xl font-bold text-[11px] border cursor-pointer transition-colors ${
                    permissionsModalEstimate.isRestricted
                      ? 'bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border-emerald-700/50'
                      : 'bg-amber-950/80 hover:bg-amber-900 text-amber-300 border-amber-700/50'
                  }`}
                >
                  {permissionsModalEstimate.isRestricted ? 'Hacer Pública 🔓' : 'Restringir 🔒'}
                </button>
              </div>

              {/* Access Requests List */}
              {(() => {
                const dedupedReqs = deduplicateAccessRequests(permissionsModalEstimate.accessRequests);
                return (
              <div className="space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Solicitudes de Permiso ({dedupedReqs.length})
                </h4>
                {dedupedReqs.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 text-center text-slate-500 text-[11px]">
                    Ningún usuario ha solicitado permiso especial todavía.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {dedupedReqs.map((req, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800"
                      >
                        <div>
                          <div className="font-bold text-white">
                            {req.fullName}{' '}
                            <span className="font-mono text-[10px] text-slate-400">
                              (@{req.username})
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Solicitado:{' '}
                            {req.requestedAt
                              ? new Date(req.requestedAt).toLocaleString('es-CL')
                              : '—'}{' '}
                            &bull; Estado:{' '}
                            <strong
                              className={
                                req.status === 'approved'
                                  ? 'text-emerald-400'
                                  : req.status === 'rejected'
                                  ? 'text-rose-400'
                                  : 'text-amber-400'
                              }
                            >
                              {req.status === 'approved'
                                ? 'Aprobado'
                                : req.status === 'rejected'
                                ? 'Rechazado'
                                : 'Pendiente'}
                            </strong>
                          </div>
                        </div>

                        <div className="flex items-center space-x-1.5">
                          {req.status !== 'approved' && (
                            <button
                              onClick={() =>
                                handleResolveAccess(permissionsModalEstimate, req.username, true)
                              }
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold cursor-pointer"
                            >
                              Aprobar
                            </button>
                          )}
                          {req.status !== 'rejected' && (
                            <button
                              onClick={() =>
                                handleResolveAccess(permissionsModalEstimate, req.username, false)
                              }
                              className="px-2.5 py-1 rounded-lg bg-rose-950 hover:bg-rose-900 text-rose-300 border border-rose-700/40 text-[10px] font-bold cursor-pointer"
                            >
                              {req.status === 'approved' ? 'Revocar' : 'Rechazar'}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
                );
              })()}
            </div>

            <div className="p-4 bg-slate-950 border-t border-slate-800 flex justify-end">
              <button
                onClick={() => setPermissionsModalEstimate(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DETAIL MODAL: ESTIMATE */}
      {selectedEstimateDetail && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="p-6 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white flex items-center flex-wrap gap-2">
                    <span>Detalle de Cotización CCW:</span>
                    {isValidEstimateId(selectedEstimateDetail.estimateId) ? (
                      <a
                        href={`https://apps.cisco.com/ccw/cpc/estimate/items/${encodeURIComponent(selectedEstimateDetail.estimateId.trim())}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-mono text-indigo-300 hover:text-cyan-300 underline underline-offset-2 transition-colors"
                        title="Abrir este Estimate directamente en Cisco Commerce Workspace (CCW)"
                      >
                        <span>{selectedEstimateDetail.estimateId}</span>
                        <ExternalLink className="w-3.5 h-3.5 text-indigo-400" />
                      </a>
                    ) : (
                      <span className="font-mono text-indigo-300">{selectedEstimateDetail.estimateId}</span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Cliente: {selectedEstimateDetail.clientFinalName} &bull; Partner:{' '}
                    <strong className="text-slate-200">
                      {formatPartnerName(selectedEstimateDetail.partnerName) || 'Intcomex Chile'}
                    </strong> &bull; Creado por:{' '}
                    {formatShortUserFirstName(selectedEstimateDetail.creator?.fullName || selectedEstimateDetail.creator?.username)} (
                    {selectedEstimateDetail.creator?.role?.toUpperCase()})
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedEstimateDetail(null)}
                className="p-2 rounded-xl bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1 custom-scrollbar">
              {/* Version Selector & Immutability Timeline */}
              {(() => {
                const { hasAccess, isOwner: _isOwner, isAdmin: _isAdmin, myRequest } = evaluateAccess(selectedEstimateDetail);
                const isViewingV0 =
                  selectedVersionTag === 'v0' || selectedVersionTag === 'v0_RAW';
                const baseV0Amt = Number(
                  selectedEstimateDetail.baselineV0Amount ??
                    selectedEstimateDetail.financialSummary?.totalNetCisco ??
                    0
                );
                const dispNet = activeVersionDetail
                  ? activeVersionDetail.netCiscoTotal
                  : isViewingV0
                  ? baseV0Amt
                  : Number(
                      selectedEstimateDetail.financialSummary?.totalNetCisco ?? baseV0Amt
                    );
                const dispTot = activeVersionDetail
                  ? activeVersionDetail.totalAmount
                  : isViewingV0
                  ? baseV0Amt
                  : Number(
                      selectedEstimateDetail.currentAmount ??
                        selectedEstimateDetail.financialSummary?.totalCotizadoIntcomex ??
                        baseV0Amt
                    );
                const versionTotalCost = activeVersionDetail && Array.isArray(activeVersionDetail.items) && activeVersionDetail.items.length > 0
                  ? activeVersionDetail.items.reduce((acc, it) => {
                      if (it.isInfoRow) return acc;
                      const qty = Number(it.qty) || 0;
                      const unitCost = Number(it.costoTotalUnitario);
                      if (Number.isFinite(unitCost) && unitCost > 0) return acc + unitCost * qty;
                      return acc + (Number(it.netCiscoUnit) || 0) * qty;
                    }, 0)
                  : null;
                const dispProfit = isViewingV0
                  ? 0
                  : activeVersionDetail
                  ? Math.max(
                      0,
                      versionTotalCost !== null
                        ? activeVersionDetail.totalAmount - versionTotalCost
                        : Number(selectedEstimateDetail.financialSummary?.gananciaIntcomexUsd ?? 0)
                    )
                  : Number(
                      selectedEstimateDetail.financialSummary?.gananciaIntcomexUsd ?? 0
                    );
                const dispMargin = isViewingV0
                  ? 0
                  : activeVersionDetail
                  ? activeVersionDetail.marginPct
                  : Number(
                      selectedEstimateDetail.financialSummary?.margenPct ?? 5.0
                    );
                const dispInt =
                  activeVersionDetail?.internacionPct ??
                  Number(
                    selectedEstimateDetail.financialSummary?.params?.internacionPct ??
                      7.0
                  );
                const dispAra =
                  activeVersionDetail?.arancelPct ??
                  Number(
                    selectedEstimateDetail.financialSummary?.params?.arancelPct ??
                      6.0
                  );
                const dispItems =
                  activeVersionDetail?.items || selectedEstimateDetail.items || [];
                const diffAmt = Math.max(0, dispTot - baseV0Amt);
                const diffPct = baseV0Amt > 0 ? (diffAmt / baseV0Amt) * 100 : 0;

                return (
                  <>
                    {/* Version Selector Bar */}
                    <div className="bg-slate-950/80 p-4 rounded-2xl border border-slate-800 space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center space-x-2">
                          <Layers className="w-4 h-4 text-cyan-400" />
                          <span className="text-xs font-bold text-slate-200">
                            Historial de Versiones (v0 Inmutable + Recálculos)
                          </span>
                          {isLoadingVersionDetail && (
                            <RefreshCw className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {!isViewingV0 && (
                            <button
                              type="button"
                              onClick={() => setShowVersionComparison(!showVersionComparison)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border ${
                                showVersionComparison
                                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-sm'
                                  : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                              }`}
                            >
                              <GitCompare className="w-3.5 h-3.5" />
                              <span>
                                {showVersionComparison ? 'Ocultar Comparativa v0' : 'Comparar v0 vs Versión'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 overflow-x-auto pb-1 custom-scrollbar">
                        {effectiveVersionList.map((ver) => {
                          const isSelected = ver.versionTag === selectedVersionTag;
                          const isVer0 =
                            ver.versionNumber === 0 ||
                            ver.versionTag === 'v0' ||
                            ver.versionTag === 'v0_RAW';
                          const isRecordActive =
                            ver.versionNumber === (selectedEstimateDetail.activeVersion ?? 1);

                          return (
                            <button
                              key={ver.versionTag}
                              type="button"
                              onClick={() => handleSelectVersionTag(ver.versionTag)}
                              disabled={isLoadingVersionDetail}
                              className={`group px-3 py-2 rounded-xl text-left border transition-all cursor-pointer flex-shrink-0 flex items-center gap-2.5 ${
                                isSelected
                                  ? isVer0
                                    ? 'bg-slate-800/90 border-slate-500 ring-1 ring-slate-400 text-white shadow-md'
                                    : 'bg-cyan-950/60 border-cyan-500 ring-1 ring-cyan-500/50 text-white shadow-md'
                                  : 'bg-slate-900 hover:bg-slate-850 border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              <span
                                className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-black uppercase ${
                                  isVer0
                                    ? 'bg-slate-700 text-slate-200'
                                    : isSelected
                                    ? 'bg-cyan-500 text-slate-950'
                                    : 'bg-indigo-950 text-indigo-300 border border-indigo-800/40'
                                }`}
                              >
                                {isVer0 ? 'v0 RAW' : ver.versionTag}
                              </span>
                              <div className="text-[11px] leading-tight">
                                <div className="font-bold flex items-center gap-1.5">
                                  <span>{isVer0 ? 'Base CCW Original' : `Margen ${ver.marginPct}%`}</span>
                                  {isRecordActive && !isVer0 && (
                                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                                      Activa
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400">
                                  {fmtCurrency(ver.totalAmount)}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Version Comparison Card (v0 vs selected) */}
                    {hasAccess && showVersionComparison && !isViewingV0 && (
                      <div className="bg-gradient-to-r from-slate-950 via-cyan-950/20 to-slate-950 p-4 rounded-2xl border border-cyan-800/40 space-y-3 animate-in fade-in">
                        <div className="flex items-center justify-between text-xs font-bold text-cyan-300">
                          <div className="flex items-center gap-2">
                            <GitCompare className="w-4 h-4 text-cyan-400" />
                            <span>Comparativa Directa: Base Original CCW (v0) vs {selectedVersionTag}</span>
                          </div>
                          <span className="text-[10px] text-slate-400 font-normal">
                            Auditoría de Inmutabilidad & Incremento Comercial
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="bg-slate-900/90 p-3 rounded-xl border border-slate-800">
                            <div className="text-[10px] text-slate-400 uppercase font-bold">
                              Costo Base v0 (Sin Margen)
                            </div>
                            <div className="text-base font-black font-mono text-white mt-0.5">
                              {fmtCurrency(baseV0Amt)}
                            </div>
                          </div>
                          <div className="bg-slate-900/90 p-3 rounded-xl border border-indigo-700/40">
                            <div className="text-[10px] text-indigo-400 uppercase font-bold">
                              Cotizado {selectedVersionTag}
                            </div>
                            <div className="text-base font-black font-mono text-emerald-400 mt-0.5">
                              {fmtCurrency(dispTot)}
                            </div>
                          </div>
                          <div className="bg-slate-900/90 p-3 rounded-xl border border-cyan-700/40">
                            <div className="text-[10px] text-cyan-400 uppercase font-bold flex items-center justify-between">
                              <span>Incremento Comercial</span>
                              <TrendingUp className="w-3.5 h-3.5 text-cyan-400" />
                            </div>
                            <div className="text-base font-black font-mono text-cyan-300 mt-0.5 flex items-baseline gap-2">
                              <span>{fmtCurrency(diffAmt)}</span>
                              <span className="text-xs text-cyan-400 font-bold">
                                (+{diffPct.toFixed(1)}%)
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Access Request Banner inside Modal if unauthorized */}
                    {!hasAccess && (
                      <div className="p-4 rounded-2xl bg-amber-950/60 border border-amber-500/50 flex flex-wrap items-center justify-between gap-3 shadow-lg">
                        <div className="flex items-center space-x-3">
                          <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-300">
                            <Lock className="w-5 h-5" />
                          </div>
                          <div>
                            <div className="font-bold text-amber-200 text-xs flex items-center gap-2">
                              <span>Cotización Restringida por @{selectedEstimateDetail.creator?.username || 'autor'}</span>
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                Datos Financieros Protegidos
                              </span>
                            </div>
                            <p className="text-[11px] text-amber-300/80 mt-0.5">
                              Los márgenes, internación, costos netos y precios comerciales están ocultos.
                              {myRequest?.status === 'pending'
                                ? ' Tu solicitud de permiso está enviada y pendiente de aprobación por el autor.'
                                : ' Solicita permiso al autor para desbloquear los valores comerciales y cargar la cotización.'}
                            </p>
                          </div>
                        </div>
                        {myRequest?.status === 'pending' ? (
                          <div className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-amber-950 text-amber-300 border border-amber-600/50 text-xs font-bold">
                            <Clock className="w-3.5 h-3.5 text-amber-400" />
                            <span>Solicitud Pendiente</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleRequestAccess(selectedEstimateDetail)}
                            disabled={requestingAccessKeys.has((selectedEstimateDetail.estimateId && selectedEstimateDetail.estimateId !== 'NA') ? selectedEstimateDetail.estimateId.trim().toUpperCase() : (selectedEstimateDetail.id || ''))}
                            className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black shadow-lg shadow-amber-500/20 transition-all cursor-pointer disabled:opacity-50"
                          >
                            <KeyRound className="w-4 h-4" />
                            <span>Solicitar Permiso al PM</span>
                          </button>
                        )}
                      </div>
                    )}

                    {/* Financial KPI Highlights & Parámetros */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800">
                        <span className="text-[10px] text-slate-400 uppercase font-bold">
                          Net Cisco {isViewingV0 ? '(Costo Base)' : ''}
                        </span>
                        <div className="text-lg font-black font-mono text-white mt-1">
                          {hasAccess ? fmtCurrency(dispNet) : <span className="text-amber-400 font-sans text-sm italic">🔒 Protegido</span>}
                        </div>
                      </div>
                      <div className="bg-slate-950 p-4 rounded-2xl border border-indigo-700/40">
                        <span className="text-[10px] text-indigo-400 uppercase font-bold">
                          {isViewingV0 ? 'Monto Base Original (v0)' : `Cotizado Intcomex (${selectedVersionTag})`}
                        </span>
                        <div className="text-lg font-black font-mono text-emerald-400 mt-1">
                          {hasAccess ? fmtCurrency(dispTot) : <span className="text-amber-400 font-sans text-sm italic">🔒 Protegido</span>}
                        </div>
                      </div>
                      <div className="bg-slate-950 p-4 rounded-2xl border border-amber-700/40">
                        <span className="text-[10px] text-amber-400 uppercase font-bold">
                          Margen / Profit
                        </span>
                        <div className="text-lg font-black font-mono text-amber-400 mt-1">
                          {hasAccess ? (isViewingV0 ? '$0.00 (v0 RAW)' : fmtCurrency(dispProfit)) : <span className="text-amber-400 font-sans text-sm italic">🔒 Protegido</span>}
                        </div>
                      </div>
                      <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800">
                        <span className="text-[10px] text-cyan-400 uppercase font-bold">
                          {isViewingV0 ? 'Estado de Versión' : 'Parámetros Aplicados'}
                        </span>
                        {hasAccess ? (
                          isViewingV0 ? (
                            <div className="mt-2 font-mono text-[11px] text-slate-400 flex items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-bold border border-slate-700">
                                Sin margen (0%)
                              </span>
                              <span className="text-[10px] text-slate-500">Inmutable</span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 mt-2 font-mono text-[11px] flex-wrap">
                              <span
                                className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40"
                                title="Margen Intcomex"
                              >
                                M: {formatPctNumber(dispMargin, 5)}%
                              </span>
                              <span
                                className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-semibold border border-cyan-500/40"
                                title="Costo de Internación"
                              >
                                Int: {formatPctNumber(dispInt, 7)}%
                              </span>
                              <span
                                className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 font-semibold border border-purple-500/40"
                                title="Arancel Aduanero"
                              >
                                Ar: {formatPctNumber(dispAra, 6)}%
                              </span>
                            </div>
                          )
                        ) : (
                          <div className="mt-2 text-amber-400 font-sans text-xs italic">🔒 Protegido (Requiere permiso)</div>
                        )}
                      </div>
                    </div>

                    {/* Items Table */}
                    <div className="border border-slate-800 rounded-2xl overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase font-bold">
                          <tr>
                            <th className="px-4 py-3">Línea</th>
                            <th className="px-4 py-3">Part Number</th>
                            <th className="px-4 py-3">Descripción</th>
                            <th className="px-4 py-3 text-center">Clasificación</th>
                            <th className="px-4 py-3 text-right">Cant</th>
                            {showVersionComparison && !isViewingV0 && (
                              <th className="px-4 py-3 text-right text-slate-400">Net Base v0</th>
                            )}
                            <th className="px-4 py-3 text-right">
                              {isViewingV0 ? 'Net Cisco Ext.' : 'Venta Ext. USD'}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60 font-mono">
                          {dispItems.map((it, idx) => {
                            const netUnit = it.originalNetCiscoUnit || it.netCiscoUnit || 0;
                            const extAmount = isViewingV0
                              ? netUnit * (it.qty || 1)
                              : it.precioVentaExtendido;

                            return (
                              <tr key={idx} className="hover:bg-slate-800/30">
                                <td className="px-4 py-2.5 text-slate-400">
                                  {it.lineNumber || idx + 1}
                                </td>
                                <td className="px-4 py-2.5 font-bold text-indigo-300">
                                  {it.partNumber}
                                </td>
                                <td className="px-4 py-2.5 font-sans text-slate-300 max-w-[240px] truncate">
                                  {it.description}
                                </td>
                                <td className="px-4 py-2.5 text-center font-sans">
                                  {it.isIntangible ? (
                                    <span className="px-2 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800/40 text-[10px] font-bold">
                                      Intangible
                                    </span>
                                  ) : it.llevaArancel ? (
                                    <span className="px-2 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-800/40 text-[10px] font-bold">
                                      Arancel {formatPctNumber(dispAra, 6)}%
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800/40 text-[10px] font-bold">
                                      Hardware
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 text-right text-slate-200">
                                  {it.qty}
                                </td>
                                {showVersionComparison && !isViewingV0 && (
                                  <td className="px-4 py-2.5 text-right text-slate-400">
                                    {hasAccess ? fmtCurrency(netUnit * (it.qty || 1)) : <span className="text-[10px] text-amber-400/80 italic">🔒 Protegido</span>}
                                  </td>
                                )}
                                <td className="px-4 py-2.5 text-right font-bold text-emerald-400">
                                  {hasAccess ? fmtCurrency(extAmount) : <span className="text-[10px] text-amber-400/80 italic">🔒 Protegido</span>}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-950 border-t border-slate-800 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setSelectedEstimateDetail(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition-colors cursor-pointer"
              >
                Cerrar
              </button>

              {(() => {
                const { hasAccess, myRequest } = evaluateAccess(selectedEstimateDetail);
                if (hasAccess) {
                  return (
                    <button
                      onClick={() => {
                        if (activeVersionDetail) {
                          const customRecord: CloudEstimateRecord = {
                            ...selectedEstimateDetail,
                            activeVersion: activeVersionDetail.versionNumber,
                            activeVersionTag: activeVersionDetail.versionTag,
                            currentAmount: activeVersionDetail.totalAmount,
                            baselineV0Amount: activeVersionDetail.netCiscoTotal,
                            financialSummary: {
                              totalNetCisco: activeVersionDetail.netCiscoTotal,
                              totalCotizadoIntcomex: activeVersionDetail.totalAmount,
                              gananciaIntcomexUsd: Math.max(
                                0,
                                Array.isArray(activeVersionDetail.items) && activeVersionDetail.items.length > 0
                                  ? activeVersionDetail.totalAmount -
                                      activeVersionDetail.items.reduce((acc, it) => {
                                        if (it.isInfoRow) return acc;
                                        const qty = Number(it.qty) || 0;
                                        const unitCost = Number(it.costoTotalUnitario);
                                        if (Number.isFinite(unitCost) && unitCost > 0) return acc + unitCost * qty;
                                        return acc + (Number(it.netCiscoUnit) || 0) * qty;
                                      }, 0)
                                  : Number(selectedEstimateDetail.financialSummary?.gananciaIntcomexUsd ?? 0)
                              ),
                              margenPct: activeVersionDetail.marginPct,
                              currency: 'USD',
                              params: {
                                ...selectedEstimateDetail.financialSummary?.params,
                                margenPct: activeVersionDetail.marginPct,
                                internacionPct:
                                  activeVersionDetail.internacionPct ??
                                  selectedEstimateDetail.financialSummary?.params?.internacionPct ??
                                  7,
                                arancelPct:
                                  activeVersionDetail.arancelPct ??
                                  selectedEstimateDetail.financialSummary?.params?.arancelPct ??
                                  6,
                              } as any,
                            },
                            items: activeVersionDetail.items,
                            itemsCount: activeVersionDetail.itemsCount,
                            customOverrideMap: activeVersionDetail.customOverrideMap || {},
                            fastTrackPromoMap: activeVersionDetail.fastTrackPromoMap,
                          };
                          handleLoadEstimate(customRecord);
                        } else if (selectedVersionTag &&
                          (selectedVersionTag === 'v0' ? 'v0_RAW' : selectedVersionTag) !== (
                          selectedEstimateDetail.activeVersionTag ?? (selectedEstimateDetail.activeVersion === 0
                            ? 'v0_RAW' : `v${selectedEstimateDetail.activeVersion ?? 1}`)
                        )) {
                          showToast('Selecciona una versión con su detalle completo antes de cargarla.', 'error');
                          return;
                        } else {
                          handleLoadEstimate(selectedEstimateDetail);
                        }
                        setSelectedEstimateDetail(null);
                      }}
                      className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-lg shadow-indigo-600/30 flex items-center space-x-2 cursor-pointer"
                    >
                      <UploadCloud className="w-4 h-4" />
                      <span>
                        {selectedVersionTag === 'v0' || selectedVersionTag === 'v0_RAW'
                          ? 'Cargar Versión v0 (RAW CCW) en Cotizador'
                          : `Cargar Versión ${selectedVersionTag || 'v1'} en Cotizador CCW`}
                      </span>
                    </button>
                  );
                }

                if (myRequest?.status === 'pending') {
                  return (
                    <div className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-amber-950 text-amber-300 border border-amber-600/50 text-xs font-bold">
                      <Clock className="w-4 h-4 text-amber-400" />
                      <span>Solicitud de Acceso Pendiente de Aprobación</span>
                    </div>
                  );
                }

                return (
                  <button
                    type="button"
                    onClick={() => handleRequestAccess(selectedEstimateDetail)}
                    className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 flex items-center space-x-2 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>Solicitar Permiso al PM para Cargar</span>
                  </button>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* DETAIL MODAL: DSV */}
      {selectedDsvDetail && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-start sm:items-center justify-center overflow-y-auto p-3 sm:p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-4xl max-h-[90dvh] my-auto flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 rounded-xl bg-amber-600/20 text-amber-400 border border-amber-500/30">
                  <FileCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    Detalle Orden DSV: Deal {selectedDsvDetail.dealId}
                  </h3>
                  <p className="text-xs text-slate-400">
                    SO: {selectedDsvDetail.soNumber} &bull; PO: {selectedDsvDetail.poNumber} &bull;
                    Reseller: {selectedDsvDetail.resellerName}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedDsvDetail(null)}
                className="p-2 rounded-xl bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto space-y-6 flex-1 custom-scrollbar">
              <div className="border border-slate-800 rounded-2xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase font-bold">
                    <tr>
                      <th className="px-4 py-3">Línea</th>
                      <th className="px-4 py-3">Cisco SKU</th>
                      <th className="px-4 py-3 text-right">Cantidad</th>
                      <th className="px-4 py-3 text-right">Reported Unit Price</th>
                      <th className="px-4 py-3 text-right">Reported Net Price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {selectedDsvDetail.items?.map((it, idx) => (
                      <tr key={idx} className="hover:bg-slate-800/30">
                        <td className="px-4 py-2.5 text-slate-400">{it.soLineNum || idx + 1}</td>
                        <td className="px-4 py-2.5 font-bold text-amber-300">
                          {it.ciscoStandardPartNumber}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-200">
                          {it.productQuantity}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-300">
                          {fmtCurrency(it.reportedProductUnitPrice)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold text-emerald-400">
                          {fmtCurrency(it.reportedNetPrice)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* End Customer Report Export Modal (3 columns only: Cliente Final, Lo que Cotizó, Cuándo se Cotizó) */}
      {isEndCustomerReportOpen && (
        <Suspense fallback={null}>
          <EndCustomerReportModal
            isOpen={isEndCustomerReportOpen}
            onClose={() => setIsEndCustomerReportOpen(false)}
            accessibleEstimates={accessibleEstimatesForReport}
            estimatesFromCache={isFromCacheOnly}
            availableMonths={availableMonths}
            onExportSuccess={(msg) => showToast(msg, 'success')}
            onExportError={(msg) => showToast(msg, 'error')}
          />
        </Suspense>
      )}

              {/* Firebase Cloud Configuration Modal (Admin only) */}
      {isAdminRole(currentUser) && isFirebaseModalOpen && (
        <Suspense fallback={null}>
          <FirebaseConfigModal
            isOpen={isFirebaseModalOpen}
            onClose={() => setIsFirebaseModalOpen(false)}
            onConfigSaved={() => fetchAllHistory(true)}
          />
        </Suspense>
      )}
    </div>
  );
}
