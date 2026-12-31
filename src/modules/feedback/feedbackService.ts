// ============================================================================
// CISCO AUTOMATED v2.1 - FEEDBACK & IMPROVEMENT TICKETING SERVICE
// Firestore Cloud Sync + Local Fallback Vault + SLA Tracking Engine
// ============================================================================

import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  orderBy,
  limit,
} from '../cloud/edgeFirestoreClient';
import {
  getFirestoreInstance,
  registerProjectScopedCleanup,
  readProjectScopedStorage,
  writeProjectScopedStorage,
} from '../cloud/firebaseConfig';
import { sanitizeForFirestore } from '../cloud/firestoreService';
import { isAppOffline, isFlushingOfflineQueueNow } from '../../core/storage/offlineModeManager';
import { enqueueOfflineAction } from '../../core/storage/offlineSyncQueue';
import { canWrite, isAdminRole } from '../../utils/accessControl';
import {
  hydrateAndMigrateCollection,
  putCollectionRecordsBatch,
} from '../storage/indexedDbCollectionStore';
import { UserSession } from '../../core/types';
import { APP_VERSION } from '../../core/appVersion';
import {
  FeedbackTicket,
  CreateTicketInput,
  TicketStatus,
  TicketPriority,
  SlaInfo,
  SlaStatus,
  TechnicalContext,
  TicketFeedbackMessage,
} from './types';

export const FEEDBACK_TICKETS_COLLECTION = 'app_feedback_tickets';
const LOCAL_FEEDBACK_CACHE_KEY = 'cisco_feedback_tickets_cache_v1';

// SLA Target Hours by Priority
export const SLA_TARGET_HOURS: Record<TicketPriority, number> = {
  CRITICAL: 4,   // 4 horas - Bloqueo de cotización / falla crítica
  HIGH: 24,      // 24 horas (1 día) - Falla importante sin workaround ágil
  MEDIUM: 72,    // 72 horas (3 días) - Ajuste relevante o mejora
  LOW: 120,      // 120 horas (5 días) - Sugerencia o idea a futuro
};

// In-Memory Cache for fast UI renders
let inMemoryTickets: FeedbackTicket[] = [];

registerProjectScopedCleanup(() => {
  inMemoryTickets = [];
});

const isTerminalTicketStatus = (status: TicketStatus): boolean =>
  status === 'RESOLVED' || status === 'CLOSED' || status === 'REJECTED';

/**
 * Computes live SLA status and remaining time for any ticket.
 */
export function computeSlaInfo(ticket: FeedbackTicket): SlaInfo {
  const targetMs = (ticket.targetHours || 72) * 60 * 60 * 1000;
  const createdMs = new Date(ticket.createdAt).getTime();

  if (ticket.status === 'REJECTED') {
    const endMs = ticket.resolvedAt
      ? new Date(ticket.resolvedAt).getTime()
      : ticket.updatedAt
        ? new Date(ticket.updatedAt).getTime()
        : createdMs;
    const elapsedMs = Math.max(0, endMs - createdMs);
    const percentUsed = Math.min(100, Math.max(0, Math.round((elapsedMs / targetMs) * 100)));
    return {
      status: 'ON_TIME',
      remainingMs: Math.max(0, targetMs - elapsedMs),
      formattedRemaining: 'Cerrado (Rechazado)',
      isBreached: false,
      percentUsed,
    };
  }

  const endMs =
    ticket.status === 'RESOLVED' || ticket.status === 'CLOSED'
      ? ticket.resolvedAt
        ? new Date(ticket.resolvedAt).getTime()
        : Date.now()
      : Date.now();

  const elapsedMs = Math.max(0, endMs - createdMs);
  const remainingMs = targetMs - elapsedMs;
  const percentUsed = Math.min(100, Math.max(0, Math.round((elapsedMs / targetMs) * 100)));
  const isBreached = remainingMs < 0;

  let status: SlaStatus = 'ON_TIME';
  if (isBreached) {
    status = 'BREACHED';
  } else if (percentUsed >= 75) {
    status = 'NEAR_BREACH';
  }

  // Format remaining or breached time
  let formattedRemaining: string;
  const absRemainingMs = Math.abs(remainingMs);
  const totalMinutes = Math.floor(absRemainingMs / (1000 * 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;

  if (ticket.status === 'RESOLVED' || ticket.status === 'CLOSED') {
    if (isBreached) {
      formattedRemaining = `Resuelto fuera de SLA (+${days > 0 ? `${days}d ` : ''}${remHours}h)`;
    } else {
      formattedRemaining = `Resuelto a tiempo (${percentUsed}% SLA usado)`;
    }
  } else {
    if (isBreached) {
      formattedRemaining = `SLA Vencido hace ${days > 0 ? `${days}d ` : ''}${remHours}h ${minutes}m`;
    } else {
      if (days > 0) {
        formattedRemaining = `${days}d ${remHours}h restantes`;
      } else if (hours > 0) {
        formattedRemaining = `${hours}h ${minutes}m restantes`;
      } else {
        formattedRemaining = `${minutes} min restantes`;
      }
    }
  }

  return {
    status,
    remainingMs,
    formattedRemaining,
    isBreached,
    percentUsed,
  };
}

/**
 * Automatically captures technical diagnostic metadata to help support troubleshoot.
 */
export function captureTechnicalContext(
  activeView: string = 'feedback',
  currentEstimateFileName?: string,
  dealId?: string,
  estimateId?: string
): TechnicalContext {
  const isDesktop = typeof window !== 'undefined' && Boolean((window as any).pywebview);
  const isPagesDev = typeof window !== 'undefined' && window.location.hostname.includes('pages.dev');

  let environment: 'Desktop' | 'Web Cloudflare' | 'Local Dev' = 'Local Dev';
  if (isDesktop) {
    environment = 'Desktop';
  } else if (isPagesDev) {
    environment = 'Web Cloudflare';
  }

  // Try to inspect global build information if stored
  let gitCommit = 'develop';
  let appVersion = APP_VERSION;
  try {
    const rawVersion = localStorage.getItem('cisco_latest_version_cache');
    if (rawVersion) {
      const parsed = JSON.parse(rawVersion);
      if (parsed.git_commit) gitCommit = parsed.git_commit;
      if (parsed.version) appVersion = parsed.version;
    }
  } catch {
    // fallback
  }

  return {
    appVersion,
    gitCommit,
    environment,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown',
    activeView,
    currentEstimateFileName,
    dealId,
    estimateId,
  };
}

/**
 * Reads local cached feedback tickets.
 */
export function getLocalCachedTickets(): FeedbackTicket[] {
  if (inMemoryTickets.length > 0) return inMemoryTickets;
  try {
    const raw = readProjectScopedStorage(LOCAL_FEEDBACK_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        inMemoryTickets = parsed;
        return inMemoryTickets;
      }
    }
  } catch (err) {
    console.warn('[feedbackService] Error al leer caché local de tickets:', err);
  }
  return [];
}

const LOCAL_FEEDBACK_MAX_BYTES = 512_000;

/**
 * Writes tickets to durable IndexedDB per-record store and safe localStorage cache.
 */
function setLocalCachedTickets(tickets: FeedbackTicket[]) {
  inMemoryTickets = tickets;
  putCollectionRecordsBatch(
    'feedback_tickets',
    tickets.filter((t) => t && t.id).map((t) => ({ id: t.id, record: t })),
    { replaceAllInScope: true }
  ).catch(() => {});

  try {
    const serialized = JSON.stringify(tickets);
    if (serialized.length <= LOCAL_FEEDBACK_MAX_BYTES) {
      writeProjectScopedStorage(LOCAL_FEEDBACK_CACHE_KEY, serialized);
    }
  } catch (err) {
    console.warn('[feedbackService] No se pudo guardar caché local de tickets:', err);
  }
}

/**
 * Generates human-friendly ticket ID: e.g. TICK-202610-8F2A
 */
function generateTicketId(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `TICK-${year}${month}-${rand}`;
}

/**
 * Retrieves all feedback tickets from Firestore with automatic IndexedDB + localStorage fallback.
 */
export async function getFeedbackTickets(forceRefresh = false): Promise<FeedbackTicket[]> {
  if (!forceRefresh && inMemoryTickets.length > 0) {
    return inMemoryTickets;
  }

  if (inMemoryTickets.length === 0) {
    try {
      const hydrated = await hydrateAndMigrateCollection<FeedbackTicket>(
        'feedback_tickets',
        [LOCAL_FEEDBACK_CACHE_KEY],
        (t) => t.id
      );
      if (hydrated.records.length > 0) {
        inMemoryTickets = hydrated.records;
      }
    } catch {}
  }

  try {
    if (isAppOffline()) {
      return getLocalCachedTickets();
    }
    const { db, isReady } = getFirestoreInstance();
    if (!isReady || !db) {
      return getLocalCachedTickets();
    }
    const colRef = collection(db, FEEDBACK_TICKETS_COLLECTION);
    const q = query(colRef, orderBy('createdAt', 'desc'), limit(150));
    
    // 8-second network timeout safeguard
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Firestore timeout')), 8000)
    );

    const snapshot = await Promise.race([getDocs(q), timeoutPromise]);
    const remoteTickets: FeedbackTicket[] = [];

    snapshot.forEach((d) => {
      const data = d.data() as FeedbackTicket;
      if (data && data.title) {
        remoteTickets.push({
          ...data,
          id: data.id || d.id,
          responses: Array.isArray(data.responses) ? data.responses : [],
          attachments: Array.isArray(data.attachments) ? data.attachments : [],
        });
      }
    });

    const localBaseline = getLocalCachedTickets();
    const pendingTicketIds = new Set<string>();
    const pendingDeleteTicketIds = new Set<string>();
    try {
      const { getPendingOfflineActions } = await import('../../core/storage/offlineSyncQueue');
      const queued = await getPendingOfflineActions();
      for (const q of queued) {
        if (typeof q.entityKey === 'string' && q.entityKey.startsWith('ticket:')) {
          const tid = String(q.entityKey).slice('ticket:'.length);
          if (q.action === 'delete_ticket') {
            pendingDeleteTicketIds.add(tid);
          } else {
            pendingTicketIds.add(tid);
          }
        }
      }
    } catch {}

    const mergedMap = new Map<string, FeedbackTicket>();
    for (const rt of remoteTickets) {
      if (!pendingDeleteTicketIds.has(rt.id)) {
        mergedMap.set(rt.id, rt);
      }
    }
    for (const lt of localBaseline) {
      if (!lt?.id || pendingDeleteTicketIds.has(lt.id)) continue;
      if (pendingTicketIds.has(lt.id)) {
        mergedMap.set(lt.id, lt);
      }
    }
    const mergedTickets = Array.from(mergedMap.values()).sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );

    setLocalCachedTickets(mergedTickets);
    return mergedTickets;
  } catch (err) {
    console.warn('[feedbackService] Firestore no disponible o timeout, usando caché local:', err);
  }

  return getLocalCachedTickets();
}

/**
 * Creates a new feedback ticket, persists it to Firestore and updates local cache.
 */
export async function createFeedbackTicket(
  input: CreateTicketInput,
  currentUser: UserSession
): Promise<{ success: boolean; ticket?: FeedbackTicket; error?: string }> {
  try {
    if (!canWrite(currentUser)) {
      return {
        success: false,
        error: 'Perfil Solo Lectura (Viewer) no autorizado para crear tickets.',
      };
    }
    const ticketId = generateTicketId();
    const createdAt = new Date().toISOString();
    const targetHours = SLA_TARGET_HOURS[input.priority] || 72;
    const dueAt = new Date(Date.now() + targetHours * 60 * 60 * 1000).toISOString();

    const techContext = {
      ...captureTechnicalContext(
        input.customContext?.activeView,
        input.customContext?.currentEstimateFileName,
        input.customContext?.dealId,
        input.customContext?.estimateId
      ),
      ...(input.customContext || {}),
    };

    const newTicket: FeedbackTicket = {
      id: ticketId,
      title: input.title.trim(),
      description: input.description.trim(),
      type: input.type,
      priority: input.priority,
      status: 'OPEN',
      module: input.module,
      targetHours,
      dueAt,
      author: {
        username: currentUser.username,
        fullName: currentUser.full_name || currentUser.username,
        email: currentUser.email || '',
        role: currentUser.role,
      },
      technicalContext: techContext,
      attachments: input.attachments || [],
      responses: [],
      readByAuthor: true,
      readBySupport: false,
      createdAt,
      updatedAt: createdAt,
    };

    // Update local cache immediately for optimistic UI response
    const cached = getLocalCachedTickets();
    const updated = [newTicket, ...cached.filter((t) => t.id !== newTicket.id)];
    setLocalCachedTickets(updated);

    // Save to Firestore (respetando Modo Offline y encolando en cola offline)
    if (isAppOffline()) {
      if (!isFlushingOfflineQueueNow()) {
        await enqueueOfflineAction(
          'save_ticket',
          { ticket: newTicket },
          { entityKey: `ticket:${ticketId}`, summary: `Ticket ${ticketId}: ${newTicket.title}` }
        ).catch(() => {});
      }
      return {
        success: true,
        ticket: newTicket,
        error: 'Modo Offline: Ticket guardado en tu PC y encolado para subir a la nube.',
      };
    }

    try {
      const { ensureFirebaseAuthSession } = await import('../cloud/firebaseConfig');
      await ensureFirebaseAuthSession().catch(() => false);
      const { db, isReady } = getFirestoreInstance();
      if (isReady && db) {
        const docRef = doc(db, FEEDBACK_TICKETS_COLLECTION, ticketId);
        const cleanPayload = sanitizeForFirestore(newTicket);
        await setDoc(docRef, cleanPayload);
      }
    } catch (fsErr: any) {
      console.warn('[feedbackService] Guardado en Firestore falló, encolado localmente:', fsErr);
      if (!isFlushingOfflineQueueNow()) {
        await enqueueOfflineAction(
          'save_ticket',
          { ticket: newTicket },
          { entityKey: `ticket:${ticketId}`, summary: `Ticket ${ticketId}: ${newTicket.title}` }
        ).catch(() => {});
      }
      return {
        success: false,
        ticket: newTicket,
        error: `Guardado en caché local y encolado, pero falló la sincronización inmediata con la nube: ${fsErr?.message || 'Permisos o red'}`,
      };
    }

    return { success: true, ticket: newTicket };
  } catch (err: any) {
    console.error('[feedbackService] Error creando ticket:', err);
    return { success: false, error: err?.message || 'Error desconocido al crear ticket' };
  }
}

/**
 * Appends a new feedback message to the ticket conversation thread and optionally updates status.
 */
export async function addFeedbackResponse(
  ticketId: string,
  message: string,
  currentUser: UserSession,
  newStatus?: TicketStatus,
  isInternalNote: boolean = false
): Promise<{ success: boolean; error?: string }> {
  try {
    const cleanMsg = message.trim();
    if (!cleanMsg) return { success: false, error: 'El mensaje de respuesta no puede estar vacío' };

    if (String(currentUser?.role || '').trim().toLowerCase() === 'viewer') {
      return { success: false, error: 'Perfil Solo Lectura (Viewer) no autorizado para responder tickets.' };
    }
    const tickets = await getFeedbackTickets();
    const index = tickets.findIndex((t) => t.id === ticketId);
    if (index === -1) return { success: false, error: 'Ticket no encontrado' };

    const currentTicket = tickets[index];
    const isSupport = isAdminRole(currentUser);
    if (newStatus !== undefined && !isSupport) {
      return { success: false, error: 'Solo los Administradores pueden cambiar el estado de los tickets.' };
    }
    const isAuthor = currentTicket.author.username === currentUser.username;
    if (!isSupport && !isAuthor) {
      return { success: false, error: 'Solo el Administrador o el autor puede responder este ticket.' };
    }
    const effectiveNewStatus = isSupport ? newStatus : undefined;
    const effectiveInternalNote = isSupport ? isInternalNote : false;

    const responseItem: TicketFeedbackMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      author: {
        username: currentUser.username,
        fullName: currentUser.full_name || currentUser.username,
        role: currentUser.role,
        isSupportTeam: isSupport,
      },
      message: cleanMsg,
      createdAt: new Date().toISOString(),
      statusChange: effectiveNewStatus,
      isInternalNote: effectiveInternalNote,
    };

    const updatedResponses = [...(currentTicket.responses || []), responseItem];
    const updatedStatus = effectiveNewStatus || currentTicket.status;
    const nowIso = new Date().toISOString();

    let resolvedAt = currentTicket.resolvedAt;
    let timeToResolutionMinutes = currentTicket.timeToResolutionMinutes;

    if (isTerminalTicketStatus(updatedStatus) && !currentTicket.resolvedAt) {
      resolvedAt = nowIso;
      const createdMs = new Date(currentTicket.createdAt).getTime();
      timeToResolutionMinutes = Math.max(0, Math.round((Date.now() - createdMs) / (1000 * 60)));
    } else if (!isTerminalTicketStatus(updatedStatus)) {
      resolvedAt = undefined;
      timeToResolutionMinutes = undefined;
    }

    const updatedTicket: FeedbackTicket = {
      ...currentTicket,
      status: updatedStatus,
      resolvedAt,
      timeToResolutionMinutes,
      responses: updatedResponses,
      updatedAt: nowIso,
      // If support replied, author has unread feedback
      readByAuthor: isSupport ? false : true,
      readBySupport: isSupport ? true : false,
    };

    tickets[index] = updatedTicket;
    setLocalCachedTickets([...tickets]);

    const deltaPayload: Record<string, unknown> = {
      responses: updatedResponses,
      readByAuthor: updatedTicket.readByAuthor,
      readBySupport: updatedTicket.readBySupport,
      updatedAt: nowIso,
      ...(isSupport
        ? {
            status: updatedStatus,
            resolvedAt: resolvedAt !== undefined ? resolvedAt : null,
            timeToResolutionMinutes: timeToResolutionMinutes !== undefined ? timeToResolutionMinutes : null,
          }
        : {}),
    };

    if (isAppOffline()) {
      if (!isFlushingOfflineQueueNow()) {
        await enqueueOfflineAction(
          'save_ticket',
          { ticketId, patch: deltaPayload },
          { entityKey: `ticket:${ticketId}`, summary: `Respuesta en ${ticketId}` }
        ).catch(() => {});
      }
      return { success: true };
    }

    // Firestore sync
    try {
      const { ensureFirebaseAuthSession } = await import('../cloud/firebaseConfig');
      await ensureFirebaseAuthSession().catch(() => false);
      const { db, isReady } = getFirestoreInstance();
      if (isReady && db) {
        const docRef = doc(db, FEEDBACK_TICKETS_COLLECTION, ticketId);
        await setDoc(docRef, sanitizeForFirestore(deltaPayload), { merge: true });
      }
    } catch (fsErr: any) {
      console.warn('[feedbackService] Error sincronizando respuesta en Firestore:', fsErr);
      if (!isFlushingOfflineQueueNow()) {
        await enqueueOfflineAction(
          'save_ticket',
          { ticketId, patch: deltaPayload },
          { entityKey: `ticket:${ticketId}`, summary: `Respuesta en ${ticketId}` }
        ).catch(() => {});
      }
      return {
        success: false,
        error: `No se pudo sincronizar la respuesta con la nube (encolada en PC): ${fsErr?.message || 'Permisos insuficientes'}`,
      };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error al agregar respuesta' };
  }
}

/**
 * Updates status of a ticket directly (e.g. In Progress, Resolved, Closed).
 */
export async function updateFeedbackTicketStatus(
  ticketId: string,
  newStatus: TicketStatus,
  currentUser: UserSession,
  statusNote?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!isAdminRole(currentUser)) {
      return { success: false, error: 'Solo los Administradores pueden cambiar el estado de los tickets.' };
    }
    const tickets = await getFeedbackTickets();
    const index = tickets.findIndex((t) => t.id === ticketId);
    if (index === -1) return { success: false, error: 'Ticket no encontrado' };

    const currentTicket = tickets[index];
    const nowIso = new Date().toISOString();

    let resolvedAt = currentTicket.resolvedAt;
    let timeToResolutionMinutes = currentTicket.timeToResolutionMinutes;

    if (isTerminalTicketStatus(newStatus) && !currentTicket.resolvedAt) {
      resolvedAt = nowIso;
      const createdMs = new Date(currentTicket.createdAt).getTime();
      timeToResolutionMinutes = Math.max(0, Math.round((Date.now() - createdMs) / (1000 * 60)));
    } else if (!isTerminalTicketStatus(newStatus)) {
      resolvedAt = undefined;
      timeToResolutionMinutes = undefined;
    }

    const updatedResponses = [...(currentTicket.responses || [])];
    if (statusNote && statusNote.trim()) {
      updatedResponses.push({
        id: `sys-${Date.now()}`,
        author: {
          username: currentUser.username,
          fullName: currentUser.full_name || currentUser.username,
          role: currentUser.role,
          isSupportTeam: isAdminRole(currentUser),
        },
        message: statusNote.trim(),
        createdAt: nowIso,
        statusChange: newStatus,
      });
    }

    const updatedTicket: FeedbackTicket = {
      ...currentTicket,
      status: newStatus,
      resolvedAt,
      timeToResolutionMinutes,
      responses: updatedResponses,
      updatedAt: nowIso,
    };

    tickets[index] = updatedTicket;
    setLocalCachedTickets([...tickets]);

    if (isAppOffline()) {
      if (!isFlushingOfflineQueueNow()) {
        await enqueueOfflineAction(
          'save_ticket',
          { ticket: updatedTicket },
          { entityKey: `ticket:${ticketId}`, summary: `Estado ${newStatus} en ${ticketId}` }
        ).catch(() => {});
      }
      return { success: true };
    }

    try {
      const { ensureFirebaseAuthSession } = await import('../cloud/firebaseConfig');
      await ensureFirebaseAuthSession().catch(() => false);
      const { db, isReady } = getFirestoreInstance();
      if (isReady && db) {
        const docRef = doc(db, FEEDBACK_TICKETS_COLLECTION, ticketId);
        const fsPayload = {
          ...sanitizeForFirestore(updatedTicket),
          ...(resolvedAt === undefined ? { resolvedAt: null, timeToResolutionMinutes: null } : {}),
        };
        await setDoc(docRef, fsPayload, { merge: true });
      }
    } catch (fsErr: any) {
      console.warn('[feedbackService] Error actualizando estado en Firestore:', fsErr);
      if (!isFlushingOfflineQueueNow()) {
        await enqueueOfflineAction(
          'save_ticket',
          { ticket: updatedTicket },
          { entityKey: `ticket:${ticketId}`, summary: `Estado ${newStatus} en ${ticketId}` }
        ).catch(() => {});
      }
      return {
        success: false,
        error: `No se pudo actualizar el estado en la nube (encolado en PC): ${fsErr?.message || 'Permisos insuficientes'}`,
      };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error al cambiar estado' };
  }
}

/**
 * Permanently deletes a feedback ticket.
 */
export async function deleteFeedbackTicket(
  ticketId: string,
  currentUser?: { username?: string; role?: string } | null
): Promise<{ success: boolean; error?: string }> {
  try {
    const tickets = await getFeedbackTickets();
    const targetTicket = tickets.find((t) => t.id === ticketId);
    if (currentUser && !isAdminRole(currentUser) && targetTicket?.author?.username !== currentUser.username) {
      return { success: false, error: 'Solo el autor o un Administrador puede eliminar este ticket.' };
    }
    const filtered = tickets.filter((t) => t.id !== ticketId);

    if (isAppOffline()) {
      setLocalCachedTickets(filtered);
      if (!isFlushingOfflineQueueNow()) {
        await enqueueOfflineAction('delete_ticket', { ticketId }, {
          entityKey: `ticket:${ticketId}`,
          summary: `Eliminar ticket: ${targetTicket?.title || ticketId}`,
        });
      }
      return { success: true };
    }

    try {
      const { db, isReady } = getFirestoreInstance();
      if (isReady && db) {
        const docRef = doc(db, FEEDBACK_TICKETS_COLLECTION, ticketId);
        await deleteDoc(docRef);
      }
    } catch (fsErr: any) {
      console.warn('[feedbackService] Error eliminando ticket de Firestore:', fsErr);
      const errMsg = fsErr?.message || String(fsErr || '');
      const isPermDenied = /permission-denied|missing or insufficient permissions/i.test(errMsg);
      return {
        success: false,
        error: isPermDenied
          ? 'Permisos insuficientes para eliminar este ticket.'
          : errMsg || 'Error eliminando ticket de la nube',
      };
    }

    setLocalCachedTickets(filtered);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error eliminando ticket' };
  }
}

/**
 * Marks ticket feedback as read by author or support team.
 */
export async function markTicketAsRead(ticketId: string, isAuthor: boolean): Promise<void> {
  const tickets = getLocalCachedTickets();
  const index = tickets.findIndex((t) => t.id === ticketId);
  if (index === -1) return;

  const current = tickets[index];
  if (isAuthor && current.readByAuthor) return;
  if (!isAuthor && current.readBySupport) return;

  const updated: FeedbackTicket = {
    ...current,
    readByAuthor: isAuthor ? true : current.readByAuthor,
    readBySupport: !isAuthor ? true : current.readBySupport,
  };

  tickets[index] = updated;
  setLocalCachedTickets([...tickets]);

  try {
    if (isAppOffline()) {
      return;
    }
    const { db, isReady } = getFirestoreInstance();
    if (isReady && db) {
      const docRef = doc(db, FEEDBACK_TICKETS_COLLECTION, ticketId);
      await setDoc(
        docRef,
        {
          readByAuthor: updated.readByAuthor,
          readBySupport: updated.readBySupport,
        },
        { merge: true }
      );
    }
  } catch {
    // silent catch
  }
}

/**
 * Generates an Outlook mailto: link to reply via email directly to the ticket author or Intcomex Cisco Support.
 */
export function generateOutlookMailtoLink(ticket: FeedbackTicket, replyText?: string): string {
  const targetEmail = ticket.author.email || 'soporte.cisco@intcomex.com';
  const subject = encodeURIComponent(
    `[${ticket.id}] Feedback Cisco Automated: ${ticket.title} (${ticket.status})`
  );

  const slaInfo = computeSlaInfo(ticket);
  const bodyText = [
    `Hola ${ticket.author.fullName},`,
    '',
    `Respecto a tu reporte en Cisco Automated:`,
    `-------------------------------------------------------`,
    `Ticket ID: ${ticket.id}`,
    `Título: ${ticket.title}`,
    `Tipo: ${ticket.type} | Prioridad: ${ticket.priority}`,
    `Módulo: ${ticket.module}`,
    `Estado Actual: ${ticket.status}`,
    `SLA: ${slaInfo.formattedRemaining}`,
    `-------------------------------------------------------`,
    '',
    replyText ? `Respuesta del Equipo Técnico:` : '',
    replyText || '',
    '',
    `Atentamente,`,
    `Equipo de Desarrollo & Producto Cisco Automated`,
    `Intcomex Chile`,
  ].join('\r\n');

  return `mailto:${targetEmail}?subject=${subject}&body=${encodeURIComponent(bodyText)}`;
}

/**
 * Persists an AI diagnosis (feasibility + proposed solution) to the ticket in local cache and Firestore.
 */
export async function saveTicketAiDiagnosis(
  ticketId: string,
  diagnosis: import('./aiFeedbackAdvisor').AiTicketDiagnosis,
  currentUser?: { username?: string; role?: string } | null
): Promise<{ success: boolean; error?: string }> {
  try {
    if (currentUser && currentUser.role === 'viewer') {
      return { success: false, error: 'Perfil Solo Lectura (Viewer) no autorizado para guardar diagnóstico IA.' };
    }
    const tickets = await getFeedbackTickets();
    const index = tickets.findIndex((t) => t.id === ticketId);
    if (index === -1) return { success: false, error: 'Ticket no encontrado' };

    const currentTicket = tickets[index];
    const isSupport = isAdminRole(currentUser);
    const isAuthor = Boolean(currentUser?.username && currentTicket.author.username === currentUser.username);
    if (!isSupport && !(isAuthor && currentTicket.aiDiagnosis == null)) {
      return {
        success: false,
        error: 'Solo un Administrador o el autor (diagnóstico inicial) puede guardar el dictamen IA.',
      };
    }
    const updatedAtIso = new Date().toISOString();
    const updatedTicket: FeedbackTicket = {
      ...currentTicket,
      aiDiagnosis: diagnosis,
      updatedAt: updatedAtIso,
    };
    const aiDelta = {
      aiDiagnosis: diagnosis,
      updatedAt: updatedAtIso,
    };

    tickets[index] = updatedTicket;
    setLocalCachedTickets([...tickets]);

    if (isAppOffline()) {
      if (!isFlushingOfflineQueueNow()) {
        await enqueueOfflineAction(
          'save_ticket',
          { ticketId, patch: aiDelta },
          { entityKey: `ticket:${ticketId}`, summary: `Diagnóstico IA en ${ticketId}` }
        ).catch(() => {});
      }
      return { success: true };
    }

    try {
      const { ensureFirebaseAuthSession } = await import('../cloud/firebaseConfig');
      await ensureFirebaseAuthSession().catch(() => false);
      const { db, isReady } = getFirestoreInstance();
      if (isReady && db) {
        const docRef = doc(db, FEEDBACK_TICKETS_COLLECTION, ticketId);
        await setDoc(docRef, sanitizeForFirestore(aiDelta), { merge: true });
      }
    } catch (fsErr: any) {
      console.warn('[feedbackService] Error guardando dictamen IA en Firestore:', fsErr);
      if (!isFlushingOfflineQueueNow()) {
        await enqueueOfflineAction(
          'save_ticket',
          { ticketId, patch: aiDelta },
          { entityKey: `ticket:${ticketId}`, summary: `Diagnóstico IA en ${ticketId}` }
        ).catch(() => {});
      }
      return {
        success: false,
        error: `No se pudo sincronizar el dictamen IA con la nube (encolado en PC): ${fsErr?.message || 'Error de red'}`,
      };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error guardando diagnóstico de IA' };
  }
}

