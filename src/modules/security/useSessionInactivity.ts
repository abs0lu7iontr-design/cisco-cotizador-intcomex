// ============================================================================
// CISCO AUTOMATED - SESSION INACTIVITY & AUTO-LOGOUT SECURITY HOOK
// Monitors mouse, keyboard & touch activity. Terminates session after 30 mins idle.
// Hardened for mobile browsers: checks elapsed time immediately on resume
// (visibilitychange / pageshow bfcache) and verifies server session on bfcache restore.
// ============================================================================

import { useEffect, useEffectEvent, useRef, useState, useCallback } from 'react';
import { verifyActiveEdgeSessionOnServer } from './edgeSessionService';
import { isAppOffline } from '../../core/storage/offlineModeManager';

export const LAST_ACTIVITY_KEY = 'cisco_auth_last_activity_ts';
export const INACTIVITY_LIMIT_MS = 30 * 60 * 1000; // 30 minutes
export const WARNING_THRESHOLD_MS = 60 * 1000; // 1 minute warning

export function clearInactivityTimestamp(): void {
  try {
    localStorage.removeItem(LAST_ACTIVITY_KEY);
  } catch {}
}

interface SessionInactivityOptions {
  isAuthenticated: boolean;
  onTimeout: () => void;
  timeoutMs?: number;
  warningMs?: number;
}

export function useSessionInactivity({
  isAuthenticated,
  onTimeout,
  timeoutMs = INACTIVITY_LIMIT_MS,
  warningMs = WARNING_THRESHOLD_MS,
}: SessionInactivityOptions) {
  const [showWarning, setShowWarning] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(0);

  const lastActivityRef = useRef<number>(0);
  const handleTimeoutEvent = useEffectEvent(() => {
    onTimeout();
  });

  // Record user activity
  const recordActivity = useCallback(() => {
    if (!isAuthenticated) return;
    const now = Date.now();
    // Throttle writes to once every 1000ms
    if (now - lastActivityRef.current > 1000) {
      lastActivityRef.current = now;
      try {
        localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
      } catch {}
      setShowWarning(false);
    }
  }, [isAuthenticated]);

  // Keep session alive on explicit user action
  const stayActive = useCallback(() => {
    const now = Date.now();
    lastActivityRef.current = now;
    try {
      localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
    } catch {}
    setShowWarning(false);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setShowWarning(false);
      return;
    }

    // Initialize timestamp on login
    const now = Date.now();
    lastActivityRef.current = now;
    try {
      localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
    } catch {}

    const evaluateInactivity = (): boolean => {
      let last = lastActivityRef.current;
      try {
        const stored = localStorage.getItem(LAST_ACTIVITY_KEY);
        if (stored) {
          const parsed = Number(stored);
          if (parsed && parsed > last) {
            last = parsed;
            lastActivityRef.current = parsed;
          }
        }
      } catch {}

      const currentNow = Date.now();
      const elapsed = currentNow - last;
      const remaining = timeoutMs - elapsed;

      if (remaining <= 0) {
        setShowWarning(false);
        clearInactivityTimestamp();
        handleTimeoutEvent();
        return true;
      }
      if (remaining <= warningMs) {
        setShowWarning(true);
        setSecondsRemaining(Math.ceil(remaining / 1000));
      } else {
        setShowWarning(false);
      }
      return false;
    };

    // Activity event listeners
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click', 'wheel'];
    const handleEvent = () => recordActivity();

    events.forEach((evt) => {
      window.addEventListener(evt, handleEvent, { passive: true });
    });

    // Immediate inactivity check when returning from mobile background / screen lock
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        evaluateInactivity();
      }
    };

    // bfcache restore protection (iOS Safari / Android Chrome back-forward cache)
    const handlePageShow = (event: PageTransitionEvent) => {
      const expired = evaluateInactivity();
      if (!expired && event.persisted && !isAppOffline()) {
        const hasDesktopBridge = Boolean((window as any).pywebview?.api);
        if (!hasDesktopBridge && window.location?.protocol?.startsWith('http')) {
          void verifyActiveEdgeSessionOnServer(true).then((res) => {
            if (!res.authenticated) {
              clearInactivityTimestamp();
              handleTimeoutEvent();
            }
          }).catch(() => {});
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);

    // Check timer loop
    const interval = setInterval(evaluateInactivity, 2000);

    return () => {
      events.forEach((evt) => {
        window.removeEventListener(evt, handleEvent);
      });
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
      clearInterval(interval);
    };
  }, [isAuthenticated, recordActivity, timeoutMs, warningMs]);

  return {
    showWarning,
    secondsRemaining,
    stayActive,
  };
}
