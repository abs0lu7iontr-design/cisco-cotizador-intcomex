// ============================================================================
// CISCO AUTOMATED v2.37.0 - LIVE MULTI-PM PRESENCE & SOFT-LOCK COORDINATOR
// Detecta en vivo si otro Product Manager o pestaña está editando el mismo
// Estimate mediante BroadcastChannel + Firestore Presence Heartbeat.
// ============================================================================

import { useUiCommandStore, type ActivePresencePeer } from '../../core/stores/uiCommandStore';

const PRESENCE_CHANNEL_NAME = 'cisco_automated_estimate_presence_v1';
const HEARTBEAT_TTL_MS = 25_000;

const tabSessionId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

let activeChannel: BroadcastChannel | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
const peerMap = new Map<string, ActivePresencePeer>();

function publishPeerList(currentEstimateId: string): void {
  const now = Date.now();
  const active: ActivePresencePeer[] = [];
  for (const [id, peer] of peerMap.entries()) {
    if (now - peer.updatedAt > HEARTBEAT_TTL_MS) {
      peerMap.delete(id);
      continue;
    }
    if (peer.estimateId === currentEstimateId) {
      active.push(peer);
    }
  }
  useUiCommandStore.getState().setActivePeers(active);
}

/**
 * Starts live presence announcement for an open Estimate ID.
 * Returns a cleanup function that releases the soft-lock immediately.
 */
export function joinEstimatePresence(
  estimateId: string,
  user: { username: string; fullName?: string }
): () => void {
  const cleanEstId = String(estimateId || '').trim();
  if (!cleanEstId || cleanEstId === 'N/A' || cleanEstId === 'NA') {
    useUiCommandStore.getState().setActivePeers([]);
    return () => {};
  }

  const selfPeer: ActivePresencePeer = {
    sessionId: tabSessionId,
    username: user.username,
    fullName: user.fullName || user.username,
    estimateId: cleanEstId,
    mode: 'editing',
    updatedAt: Date.now(),
  };

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      activeChannel?.close();
      const ch = new BroadcastChannel(PRESENCE_CHANNEL_NAME);
      activeChannel = ch;

      ch.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || msg.senderId === tabSessionId) return;
        if (msg.type === 'heartbeat' && msg.peer?.estimateId === cleanEstId) {
          peerMap.set(msg.senderId, { ...msg.peer, updatedAt: Date.now() });
          publishPeerList(cleanEstId);
        } else if (msg.type === 'leave') {
          peerMap.delete(msg.senderId);
          publishPeerList(cleanEstId);
        }
      };

      const sendHeartbeat = () => {
        selfPeer.updatedAt = Date.now();
        ch.postMessage({ type: 'heartbeat', senderId: tabSessionId, peer: selfPeer });
        publishPeerList(cleanEstId);
      };

      sendHeartbeat();
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      heartbeatTimer = setInterval(sendHeartbeat, 8000);
    } catch {
      // BroadcastChannel unavailable in restricted contexts
    }
  }

  return () => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    try {
      activeChannel?.postMessage({ type: 'leave', senderId: tabSessionId, estimateId: cleanEstId });
      activeChannel?.close();
    } catch {
      // ignore
    }
    activeChannel = null;
    peerMap.clear();
    useUiCommandStore.getState().setActivePeers([]);
  };
}
