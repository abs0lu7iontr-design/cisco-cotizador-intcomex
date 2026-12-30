// ============================================================================
// CISCO AUTOMATED v2.37.0 - LIVE MULTI-PM PRESENCE & SOFT-LOCK COORDINATOR
// Detecta en vivo si otro Product Manager o pestaña está editando el mismo
// Estimate mediante BroadcastChannel + Firestore Presence Heartbeat.
// ============================================================================

import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
  type Unsubscribe,
} from './edgeFirestoreClient';
import { useUiCommandStore, type ActivePresencePeer } from '../../core/stores/uiCommandStore';
import {
  getFirestoreInstance,
  getFirebaseAuthInstance,
  ensureFirebaseAuthSession,
  registerProjectListener,
} from './firebaseConfig';
import { buildEstimateDocId } from './firestoreService';
import { isAppOffline } from '../../core/storage/offlineModeManager';

const PRESENCE_CHANNEL_NAME = 'cisco_automated_estimate_presence_v1';
const LOCAL_HEARTBEAT_TTL_MS = 25_000;
const CLOUD_HEARTBEAT_TTL_MS = 45_000;
const CLOUD_HEARTBEAT_INTERVAL_MS = 15_000;

const tabSessionId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

let activeChannel: BroadcastChannel | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let cloudHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
let cloudUnsubscribe: Unsubscribe | null = null;

const localPeerMap = new Map<string, ActivePresencePeer>();
const cloudPeerMap = new Map<string, ActivePresencePeer>();

function publishPeerList(currentEstimateId: string): void {
  const now = Date.now();
  const merged = new Map<string, ActivePresencePeer>();

  for (const [id, peer] of localPeerMap.entries()) {
    if (now - peer.updatedAt > LOCAL_HEARTBEAT_TTL_MS) {
      localPeerMap.delete(id);
      continue;
    }
    if (peer.estimateId === currentEstimateId && peer.sessionId !== tabSessionId) {
      merged.set(peer.sessionId, peer);
    }
  }

  for (const [id, peer] of cloudPeerMap.entries()) {
    if (now - peer.updatedAt > CLOUD_HEARTBEAT_TTL_MS) {
      cloudPeerMap.delete(id);
      continue;
    }
    if (peer.estimateId === currentEstimateId && peer.sessionId !== tabSessionId) {
      merged.set(peer.sessionId, peer);
    }
  }

  useUiCommandStore.getState().setActivePeers(Array.from(merged.values()));
}

/**
 * Starts live presence announcement for an open Estimate ID across both:
 * 1) Local browser tabs (BroadcastChannel with instant hello/echo handshake)
 * 2) Cross-device PMs (Firestore `estimates/{estimateId}/presence/{sessionId}` heartbeat + onSnapshot)
 * Returns a cleanup function that releases the soft-lock immediately.
 */
export function joinEstimatePresence(
  estimateId: string,
  user: { username: string; fullName?: string; role?: string }
): () => void {
  const cleanEstId = String(estimateId || '').trim();
  if (!cleanEstId || cleanEstId === 'N/A' || cleanEstId === 'NA') {
    useUiCommandStore.getState().setActivePeers([]);
    return () => {};
  }

  const normalizedUsername = String(user.username || 'pm_user').trim().toLowerCase();
  const presenceMode: 'editing' | 'viewing' =
    String(user.role || '').toLowerCase() === 'viewer' ? 'viewing' : 'editing';
  const selfPeer: ActivePresencePeer = {
    sessionId: tabSessionId,
    username: normalizedUsername,
    fullName: String(user.fullName || user.username || 'Product Manager').trim(),
    estimateId: cleanEstId,
    mode: presenceMode,
    updatedAt: Date.now(),
  };

  // 1. Same-origin multi-tab BroadcastChannel (with instant hello echo)
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      activeChannel?.close();
      const ch = new BroadcastChannel(PRESENCE_CHANNEL_NAME);
      activeChannel = ch;

      const sendHeartbeat = (type: 'hello' | 'heartbeat' = 'heartbeat') => {
        selfPeer.updatedAt = Date.now();
        ch.postMessage({ type, senderId: tabSessionId, peer: selfPeer });
        publishPeerList(cleanEstId);
      };

      ch.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || msg.senderId === tabSessionId) return;
        if ((msg.type === 'heartbeat' || msg.type === 'hello') && msg.peer?.estimateId === cleanEstId) {
          localPeerMap.set(msg.senderId, { ...msg.peer, updatedAt: Date.now() });
          publishPeerList(cleanEstId);
          // Echo back immediately when a new tab joins so it doesn't wait 8s
          if (msg.type === 'hello') {
            selfPeer.updatedAt = Date.now();
            ch.postMessage({ type: 'heartbeat', senderId: tabSessionId, peer: selfPeer });
          }
        } else if (msg.type === 'leave') {
          localPeerMap.delete(msg.senderId);
          publishPeerList(cleanEstId);
        }
      };

      sendHeartbeat('hello');
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      heartbeatTimer = setInterval(() => sendHeartbeat('heartbeat'), 8000);
    } catch {
      // BroadcastChannel unavailable in restricted contexts
    }
  }

  // 2. Cross-machine multi-PM Firestore presence (gracefully degrades if offline/unauthenticated)
  let cloudPresenceDocRef: ReturnType<typeof doc> | null = null;
  let disposed = false;

  const startCloudPresence = async () => {
    try {
      if (isAppOffline() || disposed) return;
      await ensureFirebaseAuthSession().catch(() => false);
      if (disposed || isAppOffline()) return;
      const { db, isReady } = getFirestoreInstance();
      const auth = getFirebaseAuthInstance();
      if (!db || !isReady || !auth?.currentUser) return;

      const parentDocId = cleanEstId.startsWith('est_')
        ? cleanEstId
        : buildEstimateDocId(cleanEstId);
      const presenceColRef = collection(db, 'estimates', parentDocId, 'presence');
      cloudPresenceDocRef = doc(presenceColRef, tabSessionId);

      const writeCloudHeartbeat = async () => {
        if (disposed || !cloudPresenceDocRef || isAppOffline()) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        try {
          await setDoc(cloudPresenceDocRef, {
            sessionId: tabSessionId,
            username: normalizedUsername,
            fullName: selfPeer.fullName.slice(0, 180),
            estimateId: cleanEstId.slice(0, 100),
            mode: presenceMode,
            updatedAt: Date.now(),
          });
        } catch {
          // Non-fatal: parent estimate may not exist in cloud yet or rules/offline blocked write
        }
      };

      cloudUnsubscribe?.();
      const unsub = onSnapshot(
        presenceColRef,
        (snap) => {
          if (disposed) return;
          cloudPeerMap.clear();
          const now = Date.now();
          snap.forEach((docSnap) => {
            const data = docSnap.data() as Partial<ActivePresencePeer>;
            const sid = String(data.sessionId || docSnap.id);
            const updatedAt = Number(data.updatedAt) || 0;
            if (sid === tabSessionId) return;
            if (now - updatedAt > CLOUD_HEARTBEAT_TTL_MS) return;
            cloudPeerMap.set(sid, {
              sessionId: sid,
              username: String(data.username || 'pm'),
              fullName: String(data.fullName || data.username || 'PM'),
              estimateId: String(data.estimateId || cleanEstId),
              mode: data.mode === 'viewing' ? 'viewing' : 'editing',
              updatedAt,
            });
          });
          publishPeerList(cleanEstId);
        },
        () => {
          // Silently degrade to BroadcastChannel if estimate doesn't exist in cloud yet
        }
      );
      cloudUnsubscribe = registerProjectListener(`presence:${cleanEstId}`, unsub);

      void writeCloudHeartbeat();
      if (cloudHeartbeatTimer) clearInterval(cloudHeartbeatTimer);
      cloudHeartbeatTimer = setInterval(() => {
        void writeCloudHeartbeat();
        publishPeerList(cleanEstId);
      }, CLOUD_HEARTBEAT_INTERVAL_MS);
    } catch {
      // Non-fatal degradation to local BroadcastChannel
    }
  };

  void startCloudPresence();

  return () => {
    disposed = true;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (cloudHeartbeatTimer) {
      clearInterval(cloudHeartbeatTimer);
      cloudHeartbeatTimer = null;
    }
    try {
      cloudUnsubscribe?.();
    } catch {
      // ignore
    }
    cloudUnsubscribe = null;
    if (cloudPresenceDocRef && !isAppOffline()) {
      void deleteDoc(cloudPresenceDocRef).catch(() => {});
    }
    try {
      activeChannel?.postMessage({ type: 'leave', senderId: tabSessionId, estimateId: cleanEstId });
      activeChannel?.close();
    } catch {
      // ignore
    }
    activeChannel = null;
    localPeerMap.clear();
    cloudPeerMap.clear();
    useUiCommandStore.getState().setActivePeers([]);
  };
}
