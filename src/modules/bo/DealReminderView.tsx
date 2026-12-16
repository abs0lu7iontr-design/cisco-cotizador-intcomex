// ============================================================================
// CISCO AUTOMATED v2.1 - DEAL REMINDER VIEW (MONITOR & RECORDADOR DE DEALS)
// Seguimiento de Deals Cisco escalados a AM Cisco o Velocity Hub (VF)
// ============================================================================

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { sanitizeCsvCell } from '../../utils/exportSanitizers';
import {
  Bell,
  UserCheck,
  Zap,
  Clock,
  CheckCircle2,
  Mail,
  Plus,
  RefreshCw,
  Search,
  MessageSquare,
  Building2,
  Trash2,
  FileSpreadsheet,
  Check,
  Send,
  Package,
} from 'lucide-react';
import {
  DealReminderRecord,
  DealEscalationChannel,
  DealReminderStatus,
  DEAL_ESCALATION_METADATA,
  DEAL_STATUS_METADATA,
  calculateDealAging,
} from './dealReminderTypes';
import {
  getDealReminders,
  saveDealReminder,
  updateDealReminderStatus,
  recordDealReminderCopied,
  confirmDealReminderSent,
  addDealHistoryNote,
  deleteDealReminder,
  triggerOfflineEmailNotification,
} from './dealReminderService';
import { copyDealReminderToClipboard } from './dealEmailHelper';
import { DealReminderAlertModal } from './DealReminderAlertModal';
import { useCiscoAutomatedStore } from '../../core/store';
import { downloadContentSafe } from '../../utils/downloadHelper';
import { formatShortUserFirstName } from '../../utils/userNameUtils';
import { canWrite } from '../../utils/accessControl';
import { useToast } from '../../context/ToastContext';

interface DealReminderViewProps {
  onConvertToBo?: (deal: DealReminderRecord) => void;
}

export function DealReminderView({ onConvertToBo }: DealReminderViewProps) {
  const { currentUser, processedResult, detectedPartner } = useCiscoAutomatedStore();
  const userCanWrite = canWrite(currentUser);

  const [deals, setDeals] = useState<DealReminderRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [channelFilter, setChannelFilter] = useState<string>('ALL'); // 'ALL' | 'AM_CISCO' | 'VELOCITY_HUB'
  const [statusFilter, setStatusFilter] = useState<string>('ALL'); // 'ALL' | 'PENDING' | 'OVERDUE' | 'APPROVED'
  const [copiedDealId, setCopiedDealId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(50);
  const [sendingEmailDealId, setSendingEmailDealId] = useState<string | null>(null);
  const [isTestingOfflineCron, setIsTestingOfflineCron] = useState(false);
  const { showToast } = useToast();
  const [previewDealForAlertModal, setPreviewDealForAlertModal] = useState<DealReminderRecord | null>(null);

  // Modales
  const [isNewDealModalOpen, setIsNewDealModalOpen] = useState(false);
  const [selectedDealForNotes, setSelectedDealForNotes] = useState<DealReminderRecord | null>(null);
  const [newNoteText, setNewNoteText] = useState('');

  // Formulario Nuevo Deal (4 Campos Principales Requeridos)
  const [formDealId, setFormDealId] = useState('');
  const [formPartnerName, setFormPartnerName] = useState('');
  const [formEndCustomerName, setFormEndCustomerName] = useState('');
  const [formEscalationChannel, setFormEscalationChannel] = useState<DealEscalationChannel>('AM_CISCO');

  // Campos Opcionales Secundarios
  const [formAmContactName, setFormAmContactName] = useState('');
  const [formAmContactEmail, setFormAmContactEmail] = useState('');
  const [formVfTicketNumber, setFormVfTicketNumber] = useState('');
  const [formTargetDiscountPct, setFormTargetDiscountPct] = useState<string>('');
  const [formEstimatedTotalUsd, setFormEstimatedTotalUsd] = useState<string>('');
  const [formNotes, setFormNotes] = useState('');
  const [showOptionalFields, setShowOptionalFields] = useState(false);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const records = await getDealReminders();
      setDeals(records);
    } catch (err) {
      console.error('Error cargando Deals:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Prellenar formulario con Estimate actual si está abierto (y abrir el modal si se invoca desde el botón superior)
  const handlePreloadFromCurrentEstimate = (openModal = false) => {
    if (!processedResult) return;
    const header = processedResult.headerInfo || ({} as any);
    setFormDealId(header.dealId || '');
    setFormPartnerName(detectedPartner || header.companyName || '');
    setFormEndCustomerName(header.customerName || header.endUser || '');
    if (processedResult.calculatedProductTotal) {
      setFormEstimatedTotalUsd(String(processedResult.calculatedProductTotal));
    }
    if (openModal) {
      setIsNewDealModalOpen(true);
    }
  };

  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  // Abrir modal de nuevo deal
  const handleOpenNewDealModal = () => {
    if (!canWrite(currentUser)) return;
    // Si hay datos en el estimate actual, prellenar
    if (processedResult) {
      handlePreloadFromCurrentEstimate(false);
    } else {
      setFormDealId('');
      setFormPartnerName('');
      setFormEndCustomerName('');
      setFormEstimatedTotalUsd('');
    }
    setFormEscalationChannel('AM_CISCO');
    setFormAmContactName('');
    setFormAmContactEmail('');
    setFormVfTicketNumber('');
    setFormTargetDiscountPct('');
    setFormNotes('');
    setShowOptionalFields(false);
    setIsNewDealModalOpen(true);
  };

  // Guardar nuevo Deal
  const handleSaveNewDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite(currentUser)) return;

    const cleanDealId = formDealId.trim();
    const cleanPartner = formPartnerName.trim();
    const cleanCustomer = formEndCustomerName.trim();

    if (!cleanDealId) {
      alert('Por favor ingresa el número o ID del Deal Cisco.');
      return;
    }
    if (!cleanPartner) {
      alert('Por favor ingresa el nombre del Partner / Canal.');
      return;
    }
    if (!cleanCustomer) {
      alert('Por favor ingresa el nombre del Cliente Final.');
      return;
    }

    const nowIso = new Date().toISOString();
    const author = formatShortUserFirstName(currentUser?.full_name || currentUser?.username || 'Mauricio');
    const id = `DEAL-REM-${cleanDealId.replace(/[^A-Za-z0-9_-]/g, '')}-${Date.now().toString().slice(-4)}`;

    const newDeal: DealReminderRecord = {
      id,
      dealId: cleanDealId,
      partnerName: cleanPartner,
      endCustomerName: cleanCustomer,
      escalationChannel: formEscalationChannel,
      amContactName: formAmContactName.trim() || undefined,
      amContactEmail: formAmContactEmail.trim() || undefined,
      vfTicketNumber: formVfTicketNumber.trim() || undefined,
      targetDiscountPct:
        formTargetDiscountPct.trim() && Number.isFinite(Number(formTargetDiscountPct))
          ? Number(formTargetDiscountPct)
          : undefined,
      estimatedTotalUsd:
        formEstimatedTotalUsd.trim() && Number.isFinite(Number(formEstimatedTotalUsd))
          ? Number(formEstimatedTotalUsd)
          : undefined,
      estimateId: processedResult?.headerInfo?.estimateId || undefined,
      notes: formNotes.trim() || undefined,
      status: 'PENDING_APPROVAL',
      escalatedAt: nowIso,
      reminderCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: author,
      history: [
        {
          id: `hist-${Date.now()}`,
          date: nowIso,
          author,
          action: 'CREATED',
          comment: `Deal registrado y escalado a ${
            formEscalationChannel === 'VELOCITY_HUB' ? 'Cisco Velocity Hub (VF)' : 'AM Cisco'
          }.`,
        },
      ],
    };

    await saveDealReminder(newDeal);
    setIsNewDealModalOpen(false);
    await loadData();
  };

  // Copiar recordatorio para Outlook (registra lastReminderCopiedAt, NO envío confirmado)
  const handleCopyEmailReminder = async (deal: DealReminderRecord) => {
    const author = formatShortUserFirstName(currentUser?.full_name || currentUser?.username || 'Mauricio');
    const result = await copyDealReminderToClipboard(deal);

    if (result.success) {
      setCopiedDealId(deal.id);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopiedDealId(null), 4000);
      if (canWrite(currentUser)) {
        await recordDealReminderCopied(deal.id, author);
        await loadData();
      }
      showToast(
        result.mode === 'rich'
          ? '📋 Recordatorio copiado en formato enriquecido HTML. Recuerda presionar "Confirmar Envío" tras despacharlo en Outlook.'
          : '📋 Recordatorio copiado en texto plano. Recuerda presionar "Confirmar Envío" tras despacharlo.',
        'info'
      );
    } else {
      showToast(`No se pudo copiar al portapapeles: ${result.error || result.message}`, 'error');
    }
  };

  // Confirmar manualmente que el recordatorio fue enviado por correo
  const handleConfirmReminderSent = async (deal: DealReminderRecord) => {
    if (!canWrite(currentUser)) return;
    const author = formatShortUserFirstName(currentUser?.full_name || currentUser?.username || 'Mauricio');
    await confirmDealReminderSent(deal.id, author, 'MANUAL_CONFIRMATION');
    await loadData();
    showToast(`✅ Envío de recordatorio confirmado para Deal ${deal.dealId}.`, 'success');
  };

  // Cambiar estado rápido
  const handleStatusChange = async (deal: DealReminderRecord, newStatus: DealReminderStatus) => {
    if (!canWrite(currentUser)) return;
    const author = formatShortUserFirstName(currentUser?.full_name || currentUser?.username || 'Mauricio');
    await updateDealReminderStatus(deal.id, newStatus, author);
    await loadData();
  };

  // Agregar nota
  const handleAddNote = async () => {
    if (!canWrite(currentUser)) return;
    if (!selectedDealForNotes || !newNoteText.trim()) return;
    const author = formatShortUserFirstName(currentUser?.full_name || currentUser?.username || 'Mauricio');
    await addDealHistoryNote(selectedDealForNotes.id, author, newNoteText.trim());
    setNewNoteText('');
    await loadData();
    const refreshed = (await getDealReminders()).find((d) => d.id === selectedDealForNotes.id);
    if (refreshed) setSelectedDealForNotes(refreshed);
  };

  // Eliminar deal
  const handleDeleteDeal = async (id: string) => {
    if (!canWrite(currentUser)) return;
    if (!window.confirm('¿Estás seguro de eliminar este recordatorio de Deal?')) return;
    await deleteDealReminder(id);
    await loadData();
    showToast('Recordatorio eliminado.', 'info');
  };


  // Enviar recordatorio offline vía Cloudflare Edge Function a mauricio.skill@intcomex.com
  const handleTestOfflineEmail = async (targetDeal?: DealReminderRecord) => {
    const dealToUse = targetDeal || deals[0];
    if (!dealToUse) {
      showToast('No hay Deals registrados para probar la notificación.', 'error');
      return;
    }

    if (targetDeal) {
      setSendingEmailDealId(targetDeal.id);
    } else {
      setIsTestingOfflineCron(true);
    }

    try {
      const res = await triggerOfflineEmailNotification(dealToUse, 'mauricio.skill@intcomex.com');
      if (res.success) {
        showToast(`📧 Recordatorio offline enviado a mauricio.skill@intcomex.com (Deal: ${dealToUse.dealId})`, 'success');
      } else {
        showToast(`Aviso: ${res.message}`, 'info');
      }
    } catch (err: any) {
      showToast(`Error de envío: ${err?.message || 'Error de conexión'}`, 'error');
    } finally {
      if (targetDeal) {
        setSendingEmailDealId(null);
      } else {
        setIsTestingOfflineCron(false);
      }
    }
  };

  // Filtrado de Deals
  const filteredDeals = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return deals.filter((deal) => {
      // Búsqueda por texto
      const matchesSearch =
        !q ||
        String(deal.dealId || '').toLowerCase().includes(q) ||
        String(deal.partnerName || '').toLowerCase().includes(q) ||
        String(deal.endCustomerName || '').toLowerCase().includes(q) ||
        (deal.amContactName && String(deal.amContactName).toLowerCase().includes(q)) ||
        (deal.vfTicketNumber && String(deal.vfTicketNumber).toLowerCase().includes(q)) ||
        (deal.notes && String(deal.notes).toLowerCase().includes(q));

      // Filtro de canal
      const matchesChannel = channelFilter === 'ALL' || deal.escalationChannel === channelFilter;

      // Filtro de estado / envejecimiento
      let matchesStatus = true;
      if (statusFilter === 'PENDING') {
        matchesStatus = deal.status === 'PENDING_APPROVAL' || deal.status === 'INFO_REQUIRED';
      } else if (statusFilter === 'APPROVED') {
        matchesStatus = deal.status === 'APPROVED' || deal.status === 'CONVERTED_TO_BO';
      } else if (statusFilter === 'OVERDUE') {
        const aging = calculateDealAging(deal);
        matchesStatus = aging.isOverdue;
      }

      return matchesSearch && matchesChannel && matchesStatus;
    });
  }, [deals, searchTerm, channelFilter, statusFilter]);

  const visibleDeals = useMemo(() => filteredDeals.slice(0, visibleCount), [filteredDeals, visibleCount]);

  // Estadísticas KPI
  const stats = useMemo(() => {
    const pending = deals.filter((d) => d.status === 'PENDING_APPROVAL' || d.status === 'INFO_REQUIRED');
    const amPending = pending.filter((d) => d.escalationChannel === 'AM_CISCO');
    const vfPending = pending.filter((d) => d.escalationChannel === 'VELOCITY_HUB');
    const overdue = pending.filter((d) => calculateDealAging(d).isOverdue);
    const critical = pending.filter((d) => calculateDealAging(d).health === 'CRITICAL_OVERDUE');
    const approved = deals.filter((d) => d.status === 'APPROVED' || d.status === 'CONVERTED_TO_BO');

    return {
      total: deals.length,
      pendingCount: pending.length,
      amCount: amPending.length,
      vfCount: vfPending.length,
      overdueCount: overdue.length,
      criticalCount: critical.length,
      approvedCount: approved.length,
    };
  }, [deals]);

  // Exportar a CSV con BOM UTF-8
  const handleExportCsv = () => {
    if (deals.length === 0) return;

    const headers = [
      'Deal ID',
      'Partner / Canal',
      'Cliente Final',
      'Canal Escalamiento',
      'Estado',
      'Contacto AM / VF Ticket',
      'Descuento Solicitado %',
      'Monto Estimado USD',
      'Fecha Escalamiento',
      'Horas en Espera',
      'Recordatorios Enviados',
      'Último Recordatorio',
      'Notas',
    ];

    const rows = deals.map((d) => {
      const aging = calculateDealAging(d);
      return [
        sanitizeCsvCell(d.dealId),
        sanitizeCsvCell(d.partnerName),
        sanitizeCsvCell(d.endCustomerName),
        sanitizeCsvCell(d.escalationChannel === 'VELOCITY_HUB' ? 'Velocity Hub (VF)' : 'AM Cisco'),
        sanitizeCsvCell(DEAL_STATUS_METADATA[d.status]?.label || d.status),
        sanitizeCsvCell(d.amContactName || d.vfTicketNumber || ''),
        sanitizeCsvCell(d.targetDiscountPct ? d.targetDiscountPct + '%' : ''),
        sanitizeCsvCell(d.estimatedTotalUsd || ''),
        sanitizeCsvCell(d.escalatedAt?.slice(0, 10) || ''),
        sanitizeCsvCell(aging.elapsedHours),
        sanitizeCsvCell(d.reminderCount || 0),
        sanitizeCsvCell(d.lastReminderSentAt?.slice(0, 16) || ''),
        sanitizeCsvCell(d.notes || ''),
      ];
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');
    const filename = `Deals_Seguimiento_Intcomex_${new Date().toISOString().slice(0, 10)}.csv`;
    downloadContentSafe(csvContent, filename, 'text/csv;charset=utf-8;');
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-slate-950 text-slate-100 overflow-y-auto">
      {/* Header Bar */}
      <div className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md px-6 py-5 sticky top-0 z-20">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center space-x-3.5">
            <div className="p-2.5 bg-indigo-500/10 border border-indigo-500/30 rounded-2xl text-indigo-400 shadow-inner">
              <Bell className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2.5">
                <h1 className="text-xl font-black tracking-tight text-white">
                  Recordador & Notificador de DEALS Cisco
                </h1>
                <span className="bg-indigo-950/80 text-indigo-300 text-[11px] font-bold px-2.5 py-0.5 rounded-full border border-indigo-700/50">
                  AM & Velocity Hub (VF)
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Monitorea deals escalados, tiempos de respuesta y genera recordatorios por correo en 1 clic
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center flex-wrap gap-2.5">
            {canWrite(currentUser) && (
              <>
                <button
                  onClick={handleOpenNewDealModal}
                  className="inline-flex items-center space-x-2 px-4 py-2 bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white text-xs font-bold rounded-xl shadow-lg shadow-indigo-600/30 transition-all cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Nuevo Recordatorio de Deal</span>
                </button>

                {processedResult && (
                  <button
                    onClick={() => handlePreloadFromCurrentEstimate(true)}
                    className="hidden sm:inline-flex items-center space-x-1.5 px-3 py-2 bg-slate-800/80 hover:bg-slate-700 text-indigo-300 border border-indigo-500/30 text-xs font-medium rounded-xl transition-all cursor-pointer"
                    title="Cargar Deal, Partner y Cliente desde el Estimate activo"
                  >
                    <Zap className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Usar Estimate Activo</span>
                  </button>
                )}
              </>
            )}

            <button
              onClick={handleExportCsv}
              disabled={deals.length === 0}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-emerald-950/60 hover:bg-emerald-900/80 text-emerald-300 border border-emerald-700/50 text-xs font-semibold rounded-xl transition-all cursor-pointer"
              title="Descargar reporte en CSV"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              <span>Exportar CSV</span>
            </button>

            {canWrite(currentUser) && (
              <button
                onClick={() => handleTestOfflineEmail()}
                disabled={isTestingOfflineCron || deals.length === 0}
                className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-sky-950/60 hover:bg-sky-900/80 text-sky-300 border border-sky-600/40 text-xs font-semibold rounded-xl transition-all cursor-pointer shadow-sm"
                title="Probar envío automático offline por correo a mauricio.skill@intcomex.com"
              >
                <Send className={`w-3.5 h-3.5 text-sky-400 ${isTestingOfflineCron ? 'animate-spin' : ''}`} />
                <span>{isTestingOfflineCron ? 'Enviando...' : 'Probar Email Offline'}</span>
              </button>
            )}

            <button
              onClick={loadData}
              disabled={isLoading}
              className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-xl transition-all cursor-pointer"
              title="Recargar Deals"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-indigo-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-5">
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 shadow-sm">
            <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
              Total Deals
            </span>
            <div className="flex items-baseline space-x-1.5 mt-1">
              <span className="text-xl font-black text-white">{stats.total}</span>
              <span className="text-[11px] text-slate-500">registrados</span>
            </div>
          </div>

          <div className="bg-amber-950/20 border border-amber-800/30 rounded-2xl p-3 shadow-sm">
            <span className="text-[10px] uppercase font-bold text-amber-400/80 tracking-wider block">
              En Espera Total
            </span>
            <div className="flex items-baseline space-x-1.5 mt-1">
              <span className="text-xl font-black text-amber-300">{stats.pendingCount}</span>
              <span className="text-[11px] text-amber-400/70">pendientes</span>
            </div>
          </div>

          <div className="bg-indigo-950/20 border border-indigo-800/30 rounded-2xl p-3 shadow-sm">
            <span className="text-[10px] uppercase font-bold text-indigo-400/80 tracking-wider block">
              Escalados AM Cisco
            </span>
            <div className="flex items-baseline space-x-1.5 mt-1">
              <span className="text-xl font-black text-indigo-300">{stats.amCount}</span>
              <span className="text-[11px] text-indigo-400/70">en revisión AM</span>
            </div>
          </div>

          <div className="bg-cyan-950/20 border border-cyan-800/30 rounded-2xl p-3 shadow-sm">
            <span className="text-[10px] uppercase font-bold text-cyan-400/80 tracking-wider block">
              Velocity Hub (VF)
            </span>
            <div className="flex items-baseline space-x-1.5 mt-1">
              <span className="text-xl font-black text-cyan-300">{stats.vfCount}</span>
              <span className="text-[11px] text-cyan-400/70">en cola VF</span>
            </div>
          </div>

          <div className="bg-rose-950/20 border border-rose-800/40 rounded-2xl p-3 shadow-sm">
            <span className="text-[10px] uppercase font-bold text-rose-400/80 tracking-wider block">
              Requieren Seguimiento
            </span>
            <div className="flex items-baseline space-x-1.5 mt-1">
              <span className="text-xl font-black text-rose-300">{stats.overdueCount}</span>
              <span className="text-[11px] text-rose-400/70">&gt; 24h sin resp.</span>
            </div>
          </div>

          <div className="bg-emerald-950/20 border border-emerald-800/30 rounded-2xl p-3 shadow-sm">
            <span className="text-[10px] uppercase font-bold text-emerald-400/80 tracking-wider block">
              Aprobados / Con OC
            </span>
            <div className="flex items-baseline space-x-1.5 mt-1">
              <span className="text-xl font-black text-emerald-300">{stats.approvedCount}</span>
              <span className="text-[11px] text-emerald-400/70">cerrados</span>
            </div>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 mt-4 pt-3 border-t border-slate-800/80">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Buscar por Deal ID, Partner, Cliente Final, AM..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-900 border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
            />
          </div>

          <div className="flex items-center flex-wrap gap-2">
            {/* Filter by Escalation Channel */}
            <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl p-0.5 text-xs">
              <button
                onClick={() => setChannelFilter('ALL')}
                className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                  channelFilter === 'ALL' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Todos
              </button>
              <button
                onClick={() => setChannelFilter('AM_CISCO')}
                className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer flex items-center space-x-1 ${
                  channelFilter === 'AM_CISCO' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <UserCheck className="w-3 h-3" />
                <span>AM Cisco</span>
              </button>
              <button
                onClick={() => setChannelFilter('VELOCITY_HUB')}
                className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer flex items-center space-x-1 ${
                  channelFilter === 'VELOCITY_HUB' ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Zap className="w-3 h-3" />
                <span>Velocity Hub (VF)</span>
              </button>
            </div>

            {/* Filter by Status / Aging */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-slate-900 border border-slate-700 text-slate-300 text-xs rounded-xl px-2.5 py-1.5 focus:outline-none focus:border-indigo-500"
            >
              <option value="ALL">Todos los Estados</option>
              <option value="PENDING">Solo Pendientes</option>
              <option value="OVERDUE">⚠️ Requieren Seguimiento (&gt; 24h)</option>
              <option value="APPROVED">Solo Aprobados / Con OC</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Deals List */}
      <div className="p-6 space-y-3.5">
        {filteredDeals.length === 0 ? (
          <div className="bg-slate-900/50 border border-slate-800 rounded-3xl p-12 text-center">
            <div className="w-14 h-14 bg-indigo-950/40 border border-indigo-700/30 rounded-2xl flex items-center justify-center mx-auto text-indigo-400 mb-4">
              <Bell className="w-7 h-7 opacity-80" />
            </div>
            <h3 className="text-base font-bold text-white mb-1">No se encontraron Deals con estos filtros</h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto mb-5">
              Registra un nuevo Deal escalado a AM Cisco o Velocity Hub para comenzar su seguimiento y recordatorios.
            </p>
            <button
              onClick={handleOpenNewDealModal}
              className="inline-flex items-center space-x-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl transition-all cursor-pointer shadow-lg shadow-indigo-600/30"
            >
              <Plus className="w-4 h-4" />
              <span>Registrar Primer Deal</span>
            </button>
          </div>
        ) : (
          visibleDeals.map((deal) => {
            const aging = calculateDealAging(deal);
            const isVF = deal.escalationChannel === 'VELOCITY_HUB';
            const channelMeta =
              DEAL_ESCALATION_METADATA[deal.escalationChannel] || DEAL_ESCALATION_METADATA.AM_CISCO;
            const statusMeta =
              DEAL_STATUS_METADATA[deal.status] || DEAL_STATUS_METADATA.PENDING_APPROVAL;
            const isCopied = copiedDealId === deal.id;

            return (
              <div
                key={deal.id}
                className={`bg-slate-900/90 border rounded-2xl p-4 sm:p-5 transition-all hover:border-slate-700 shadow-md ${
                  aging.health === 'CRITICAL_OVERDUE'
                    ? 'border-rose-900/60 bg-gradient-to-r from-rose-950/20 to-slate-900/90'
                    : aging.health === 'NEEDS_FOLLOW_UP'
                      ? 'border-amber-900/60 bg-gradient-to-r from-amber-950/15 to-slate-900/90'
                      : 'border-slate-800'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Left Column: Deal Identity & Partner */}
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex items-center flex-wrap gap-2">
                      {/* Channel Badge */}
                      <span
                        className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${channelMeta.badgeBg} ${channelMeta.badgeText} ${channelMeta.borderClass}`}
                      >
                        {isVF ? <Zap className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                        <span>{channelMeta.shortLabel}</span>
                      </span>

                      {/* Status Badge */}
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusMeta.badgeClass}`}>
                        {statusMeta.label}
                      </span>

                      {/* Aging Badge */}
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${aging.badgeClass}`}>
                        <Clock className="w-3 h-3 inline mr-1" />
                        {aging.label}
                      </span>

                      {deal.reminderCount > 0 && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-950/70 text-emerald-300 border border-emerald-700/50">
                          {deal.reminderCount} envío(s) confirmado(s)
                        </span>
                      )}

                      {(deal.reminderCopyCount || 0) > 0 && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                          {deal.reminderCopyCount} copia(s)
                        </span>
                      )}
                    </div>

                    {/* Deal ID and Customer info */}
                    <div className="flex items-baseline flex-wrap gap-x-3 gap-y-1">
                      <span className="font-mono text-base font-extrabold text-cyan-400">
                        {deal.dealId}
                      </span>
                      <span className="text-sm font-bold text-white flex items-center space-x-1">
                        <Building2 className="w-3.5 h-3.5 text-slate-400 inline" />
                        <span>{deal.partnerName}</span>
                      </span>
                      <span className="text-xs text-slate-400">
                        → Cliente: <strong className="text-slate-200">{deal.endCustomerName}</strong>
                      </span>
                    </div>

                    {/* Secondary details */}
                    <div className="flex items-center flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                      {deal.amContactName && (
                        <span>
                          AM Asignado: <strong className="text-indigo-300">{deal.amContactName}</strong>
                        </span>
                      )}
                      {deal.vfTicketNumber && (
                        <span>
                          Caso VF: <strong className="text-cyan-300 font-mono">{deal.vfTicketNumber}</strong>
                        </span>
                      )}
                      {deal.targetDiscountPct && (
                        <span>
                          Desc. Solicitado: <strong className="text-emerald-400">{deal.targetDiscountPct}%</strong>
                        </span>
                      )}
                      {deal.estimatedTotalUsd && deal.estimatedTotalUsd > 0 && (
                        <span>
                          Monto: <strong className="text-slate-200 font-mono">${deal.estimatedTotalUsd.toLocaleString('en-US')} USD</strong>
                        </span>
                      )}
                      {deal.lastReminderCopiedAt && (
                        <span className="text-slate-400">
                          Última copia: {new Date(deal.lastReminderCopiedAt).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}{' '}
                          ({new Date(deal.lastReminderCopiedAt).toLocaleDateString('es-CL')})
                        </span>
                      )}
                      {deal.lastReminderSentAt && (
                        <span className="text-emerald-400/90 font-medium">
                          Último envío confirmado: {new Date(deal.lastReminderSentAt).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}{' '}
                          ({new Date(deal.lastReminderSentAt).toLocaleDateString('es-CL')})
                        </span>
                      )}
                    </div>

                    {deal.notes && (
                      <p className="text-xs text-slate-300 bg-slate-950/60 border border-slate-800/80 rounded-xl px-3 py-1.5 italic max-w-3xl">
                        "{deal.notes}"
                      </p>
                    )}
                  </div>

                  {/* Right Column: Actions */}
                  <div className="flex items-center flex-wrap gap-2 shrink-0 self-start lg:self-center">
                    {/* Botón Principal: Copiar Recordatorio Correo Outlook */}
                    <button
                      onClick={() => handleCopyEmailReminder(deal)}
                      className={`inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-md ${
                        isCopied
                          ? 'bg-emerald-600 text-white shadow-emerald-600/40 scale-105'
                          : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/30'
                      }`}
                      title="Copiar correo formal con saludo según hora para Outlook (registra copia)"
                    >
                      {isCopied ? <Check className="w-4 h-4" /> : <Mail className="w-4 h-4" />}
                      <span>{isCopied ? '¡Copiado para Outlook!' : 'Copiar Correo Recordatorio'}</span>
                    </button>

                    {/* Botón Confirmación Manual de Envío */}
                    <button
                      onClick={() => handleConfirmReminderSent(deal)}
                      className="inline-flex items-center space-x-1.5 px-3 py-2 bg-emerald-950/60 hover:bg-emerald-900/80 text-emerald-300 border border-emerald-600/50 rounded-xl text-xs font-bold transition-all cursor-pointer"
                      title="Confirmar explícitamente que el correo de recordatorio ya fue enviado"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Confirmar Envío</span>
                    </button>

                    {/* Botón Simular Pop-up Alerta */}
                    <button
                      onClick={() => setPreviewDealForAlertModal(deal)}
                      className="inline-flex items-center space-x-1.5 px-3 py-2 bg-amber-950/40 hover:bg-amber-900/60 text-amber-300 border border-amber-600/40 rounded-xl text-xs font-semibold transition-all cursor-pointer"
                      title="Probar ventana emergente (Pop-up) con opciones de posponer y aprobar"
                    >
                      <Bell className="w-3.5 h-3.5 text-amber-400" />
                      <span>Simular Pop-up</span>
                    </button>

                    {/* Botón Despachar Email Offline */}
                    <button
                      onClick={() => handleTestOfflineEmail(deal)}
                      disabled={sendingEmailDealId === deal.id}
                      className="inline-flex items-center space-x-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/30 rounded-xl text-xs font-semibold transition-all cursor-pointer"
                      title="Enviar recordatorio offline inmediato a mauricio.skill@intcomex.com"
                    >
                      <Send className={`w-3.5 h-3.5 text-sky-400 ${sendingEmailDealId === deal.id ? 'animate-spin' : ''}`} />
                      <span>{sendingEmailDealId === deal.id ? 'Enviando...' : 'Email Offline'}</span>
                    </button>

                    {/* Botón Convertir a Seguimiento BO */}
                    {onConvertToBo && (
                      <button
                        onClick={() => onConvertToBo(deal)}
                        className="inline-flex items-center space-x-1.5 px-3 py-2 bg-purple-950/60 hover:bg-purple-900/80 text-purple-300 border border-purple-700/50 rounded-xl text-xs font-semibold transition-all cursor-pointer"
                        title="Crear seguimiento en Tracking BO con estos datos"
                      >
                        <Package className="w-3.5 h-3.5 text-purple-400" />
                        <span>Pasar a BO</span>
                      </button>
                    )}

                    {/* Selector de Estado Rápido */}
                    <select
                      value={deal.status}
                      disabled={!userCanWrite}
                      onChange={(e) => handleStatusChange(deal, e.target.value as DealReminderStatus)}
                      className="bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-xl px-2.5 py-2 focus:outline-none focus:border-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="PENDING_APPROVAL">🟡 En Espera</option>
                      <option value="APPROVED">🟢 Aprobado por Cisco</option>
                      <option value="INFO_REQUIRED">🔵 Requiere Info</option>
                      <option value="REJECTED">🔴 Rechazado</option>
                      <option value="CONVERTED_TO_BO">🟣 Con OC (BO)</option>
                    </select>

                    {/* Bitácora / Notas */}
                    <button
                      onClick={() => setSelectedDealForNotes(deal)}
                      className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-xl transition-all cursor-pointer relative"
                      title="Ver bitácora y agregar notas"
                    >
                      <MessageSquare className="w-4 h-4" />
                      {(deal.history?.length || 0) > 0 && (
                        <span className="absolute -top-1 -right-1 w-4 h-4 bg-indigo-600 text-white rounded-full text-[9px] font-bold flex items-center justify-center">
                          {deal.history.length}
                        </span>
                      )}
                    </button>

                    {/* Eliminar */}
                    {userCanWrite && (
                      <button
                        onClick={() => handleDeleteDeal(deal.id)}
                        className="p-2 bg-slate-900 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 border border-slate-800 hover:border-rose-800/50 rounded-xl transition-all cursor-pointer"
                        title="Eliminar este recordatorio"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
        {filteredDeals.length > visibleDeals.length && (
          <div className="pt-2 flex items-center justify-between text-xs text-slate-400">
            <span>Mostrando {visibleDeals.length} de {filteredDeals.length} deals</span>
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + 50)}
              className="px-3.5 py-1.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-300 border border-indigo-500/40 font-bold cursor-pointer"
            >
              Mostrar 50 más
            </button>
          </div>
        )}
      </div>

      {/* Modal: Registrar Nuevo Recordatorio de Deal */}
      {isNewDealModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-xl p-6 shadow-2xl relative my-8">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800 mb-5">
              <div className="flex items-center space-x-3">
                <div className="p-2 bg-indigo-600/20 text-indigo-400 rounded-xl border border-indigo-500/30">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Nuevo Recordatorio de Deal</h3>
                  <p className="text-xs text-slate-400">Ingresa los 4 datos clave para iniciar el seguimiento</p>
                </div>
              </div>
              <button
                onClick={() => setIsNewDealModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveNewDeal} className="space-y-4">
              {/* Canal de Escalamiento (1 de las 4 cosas pedidas) */}
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-2">
                  1. Canal de Escalamiento <span className="text-indigo-400">*</span>
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setFormEscalationChannel('AM_CISCO')}
                    className={`p-3 rounded-2xl border text-left flex items-center space-x-3 transition-all cursor-pointer ${
                      formEscalationChannel === 'AM_CISCO'
                        ? 'bg-indigo-950/70 border-indigo-500 text-white ring-2 ring-indigo-500/40 shadow-lg'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <div className="p-2 bg-indigo-600/20 rounded-xl text-indigo-400">
                      <UserCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white">AM Cisco</div>
                      <div className="text-[10px] text-slate-400">Account Manager</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormEscalationChannel('VELOCITY_HUB')}
                    className={`p-3 rounded-2xl border text-left flex items-center space-x-3 transition-all cursor-pointer ${
                      formEscalationChannel === 'VELOCITY_HUB'
                        ? 'bg-cyan-950/70 border-cyan-500 text-white ring-2 ring-cyan-500/40 shadow-lg'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <div className="p-2 bg-cyan-600/20 rounded-xl text-cyan-400">
                      <Zap className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white">Velocity Hub (VF)</div>
                      <div className="text-[10px] text-slate-400">Cisco Express Portal</div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Deal ID (2 de 4) */}
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  2. Número o ID del Deal <span className="text-indigo-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="ej. DEAL-9988221 o 981245"
                  value={formDealId}
                  onChange={(e) => setFormDealId(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Partner Name (3 de 4) */}
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  3. Nombre del Partner / Reseller <span className="text-indigo-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="ej. Sonda Chile, Telefónica Tech, Adexus..."
                  value={formPartnerName}
                  onChange={(e) => setFormPartnerName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Cliente Final (4 de 4) */}
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  4. Nombre del Cliente Final <span className="text-indigo-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="ej. Banco Santander, Codelco, Entel..."
                  value={formEndCustomerName}
                  onChange={(e) => setFormEndCustomerName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Toggle Campos Opcionales */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowOptionalFields(!showOptionalFields)}
                  className="text-xs text-indigo-400 hover:text-indigo-300 font-semibold flex items-center space-x-1 cursor-pointer"
                >
                  <span>{showOptionalFields ? '− Ocultar detalles adicionales' : '+ Agregar detalles opcionales (Contacto, % descuento, notas)'}</span>
                </button>
              </div>

              {/* Campos Opcionales Expandibles */}
              {showOptionalFields && (
                <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-2xl space-y-3 animate-fade-in">
                  {formEscalationChannel === 'AM_CISCO' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                          Nombre del AM Cisco
                        </label>
                        <input
                          type="text"
                          placeholder="ej. Rodrigo Alarcón"
                          value={formAmContactName}
                          onChange={(e) => setFormAmContactName(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                          Email del AM Cisco
                        </label>
                        <input
                          type="email"
                          placeholder="ej. am@cisco.com"
                          value={formAmContactEmail}
                          onChange={(e) => setFormAmContactEmail(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500"
                        />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Número de Caso / Ticket VF (Opcional)
                      </label>
                      <input
                        type="text"
                        placeholder="ej. VF-782910"
                        value={formVfTicketNumber}
                        onChange={(e) => setFormVfTicketNumber(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white font-mono placeholder-slate-500"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Descuento Solicitado (%)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        placeholder="ej. 68.5"
                        value={formTargetDiscountPct}
                        onChange={(e) => setFormTargetDiscountPct(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Monto Estimado Solución (USD)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="ej. 45000"
                        value={formEstimatedTotalUsd}
                        onChange={(e) => setFormEstimatedTotalUsd(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Notas / Justificación Comercial
                    </label>
                    <textarea
                      rows={2}
                      placeholder="ej. Licitación pública, competencia con Fortinet, solicitud de aprobación DART..."
                      value={formNotes}
                      onChange={(e) => setFormNotes(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500"
                    />
                  </div>
                </div>
              )}

              {/* Botones Guardar / Cancelar */}
              <div className="flex items-center justify-end space-x-3 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsNewDealModalOpen(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl shadow-lg shadow-indigo-600/30 transition-all cursor-pointer"
                >
                  Guardar y Activar Recordatorio
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Bitácora de Historial y Notas del Deal */}
      {selectedDealForNotes && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-xl p-6 shadow-2xl relative my-8">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800 mb-4">
              <div>
                <h3 className="text-base font-bold text-white flex items-center space-x-2">
                  <MessageSquare className="w-5 h-5 text-indigo-400" />
                  <span>Bitácora de Seguimiento</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 font-mono">
                  Deal: <strong className="text-cyan-400">{selectedDealForNotes.dealId}</strong> • {selectedDealForNotes.partnerName}
                </p>
              </div>
              <button
                onClick={() => setSelectedDealForNotes(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Lista de notas anteriores */}
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1 mb-4 custom-scrollbar">
              {(selectedDealForNotes.history || []).length === 0 ? (
                <p className="text-xs text-slate-500 italic text-center py-6">
                  No hay notas registradas para este Deal aún.
                </p>
              ) : (
                selectedDealForNotes.history.map((hist) => (
                  <div key={hist.id} className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3 text-xs">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                      <span className="font-semibold text-indigo-300" title={hist.author}>
                        {formatShortUserFirstName(hist.author)}
                      </span>
                      <span>{new Date(hist.date).toLocaleString('es-CL')}</span>
                    </div>
                    <p className="text-slate-200 leading-relaxed">{hist.comment}</p>
                  </div>
                ))
              )}
            </div>

            {/* Input para agregar nueva nota */}
            <div className="space-y-2 pt-3 border-t border-slate-800">
              <label className="block text-xs font-semibold text-slate-300">
                Agregar Nota / Comentario de Seguimiento:
              </label>
              <div className="flex items-center space-x-2">
                <input
                  type="text"
                  placeholder="ej. AM comentó que revisará el Deal hoy a las 16:00..."
                  value={newNoteText}
                  onChange={(e) => setNewNoteText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddNote();
                    }
                  }}
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleAddNote}
                  disabled={!newNoteText.trim()}
                  className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center space-x-1"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Nota</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Interactivo de Simulación / Vista Previa de Pop-up Alerta */}
      {previewDealForAlertModal && (
        <DealReminderAlertModal
          deals={[previewDealForAlertModal]}
          isOpen={true}
          onClose={() => setPreviewDealForAlertModal(null)}
          onRefreshData={loadData}
        />
      )}
    </div>
  );
}
