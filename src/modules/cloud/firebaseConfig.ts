// ============================================================================
// CISCO AUTOMATED - FIREBASE FIRESTORE INITIALIZATION & PROJECT ISOLATION (v10+)
// Consumes environment variables dynamically with per-project instance & cache isolation
// ============================================================================

import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getFirestore, Firestore } from 'firebase/firestore';
import { getAuth, signInWithCustomToken, signOut, Auth } from 'firebase/auth';
import { FirebaseCustomConfig } from './types';
import { resolveEdgeApiUrl } from '../../utils/edgeCors';

export const STORAGE_KEY_CUSTOM_CONFIG = 'cisco_firebase_custom_config';

export interface ProjectExecutionContext {
  projectId: string;
  projectScopeKey: string;
  fingerprint: string;
  epoch: number;
}

type ProjectCleanupCallback = (prevProjectId: string, nextProjectId: string) => void;

let firebaseAppInstance: FirebaseApp | null = null;
let firestoreDbInstance: Firestore | null = null;
let activeConfigFingerprint: string | null = null;
let activeProjectEpoch = 1;

const projectInstancesByFingerprint = new Map<
  string,
  { app: FirebaseApp; db: Firestore; config: FirebaseCustomConfig }
>();
const activeListenersRegistry = new Map<string, () => void>();
const cleanupCallbacksRegistry = new Set<ProjectCleanupCallback>();

/**
 * Reads environment variables injected by Vite based on the active mode (.env.development / .env.production)
 */
export function getEnvFirebaseConfig(): FirebaseCustomConfig {
  const env =
    typeof import.meta !== 'undefined' && (import.meta as any).env
      ? (import.meta as any).env
      : ({} as Record<string, string>);

  return {
    apiKey: (env.VITE_FIREBASE_API_KEY as string) || '',
    authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN as string) || '',
    projectId: (env.VITE_FIREBASE_PROJECT_ID as string) || '',
    storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET as string) || '',
    messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID as string) || '',
    appId: (env.VITE_FIREBASE_APP_ID as string) || '',
    measurementId: (env.VITE_FIREBASE_MEASUREMENT_ID as string) || '',
  };
}

/**
 * Normalizes a projectId into a safe, deterministic storage/app scope key.
 */
export function normalizeProjectScopeKey(projectId?: string): string {
  const defaultPid = getEnvFirebaseConfig().projectId || 'default_local';
  const raw = String(projectId !== undefined ? projectId : defaultPid).trim();
  const clean = (raw || 'default_local').toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return clean || 'default_local';
}

/**
 * Computes a deterministic fingerprint for a FirebaseCustomConfig so changes in
 * projectId, apiKey, or appId trigger clean instance switching.
 */
export function computeFirebaseConfigFingerprint(config: FirebaseCustomConfig): string {
  const pid = normalizeProjectScopeKey(config?.projectId);
  const api = String(config?.apiKey || '').trim();
  const appId = String(config?.appId || '').trim();
  return `${pid}::${api}::${appId}`;
}

export function getActiveFirebaseConfig(): FirebaseCustomConfig {
  try {
    if (typeof localStorage !== 'undefined') {
      const custom = localStorage.getItem(STORAGE_KEY_CUSTOM_CONFIG);
      if (custom) {
        const parsed = JSON.parse(custom);
        if (parsed && parsed.projectId && parsed.apiKey) {
          return parsed;
        }
      }
    }
  } catch {}

  return getEnvFirebaseConfig();
}

/**
 * Returns the active project scope key (e.g. 'cisco_automated' or custom project ID).
 */
export function getActiveProjectScopeKey(): string {
  return normalizeProjectScopeKey(getActiveFirebaseConfig().projectId);
}

/**
 * Returns whether the given projectId (or current active project) is the default environment project.
 * If no custom config is stored in `STORAGE_KEY_CUSTOM_CONFIG`, or if the custom config has the same
 * projectId as the environment default, it is treated as the default project.
 */
export function isDefaultFirebaseProject(projectId?: string): boolean {
  const envPid = normalizeProjectScopeKey(getEnvFirebaseConfig().projectId);
  if (projectId !== undefined) {
    return normalizeProjectScopeKey(projectId) === envPid;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const custom = localStorage.getItem(STORAGE_KEY_CUSTOM_CONFIG);
      if (!custom) return true;
      const parsed = JSON.parse(custom);
      if (parsed && parsed.projectId) {
        return normalizeProjectScopeKey(parsed.projectId) === envPid;
      }
    }
  } catch {}
  return true;
}

/**
 * Captures the current project execution context before starting an async operation.
 * Used with `isProjectContextCurrent(ctx)` to discard late responses after a project switch.
 */
export function captureProjectContext(): ProjectExecutionContext {
  const cfg = getActiveFirebaseConfig();
  return {
    projectId: cfg.projectId || 'default_local',
    projectScopeKey: normalizeProjectScopeKey(cfg.projectId),
    fingerprint: computeFirebaseConfigFingerprint(cfg),
    epoch: activeProjectEpoch,
  };
}

/**
 * Verifies whether a captured project context is still the active project context.
 * Returns false if the user switched projects (or if epoch advanced due to project switch).
 */
export function isProjectContextCurrent(
  captured: Pick<ProjectExecutionContext, 'projectId'> & { epoch?: number; fingerprint?: string }
): boolean {
  if (!captured) return false;
  const currentCfg = getActiveFirebaseConfig();
  const currentScope = normalizeProjectScopeKey(currentCfg.projectId);
  const capturedScope = normalizeProjectScopeKey(captured.projectId);
  if (currentScope !== capturedScope) return false;
  if (captured.epoch !== undefined && captured.epoch !== activeProjectEpoch) return false;
  if (
    captured.fingerprint !== undefined &&
    captured.fingerprint !== computeFirebaseConfigFingerprint(currentCfg)
  ) {
    return false;
  }
  return true;
}

/**
 * Registers an active real-time listener or background subscription tied to the current project.
 * Automatically unsubscribed when the active Firebase project changes.
 */
export function registerProjectListener(listenerId: string, unsubscribe: () => void): () => void {
  const existing = activeListenersRegistry.get(listenerId);
  if (existing) {
    try {
      existing();
    } catch {}
  }
  activeListenersRegistry.set(listenerId, unsubscribe);
  return () => {
    const current = activeListenersRegistry.get(listenerId);
    if (current === unsubscribe) {
      activeListenersRegistry.delete(listenerId);
    }
  };
}

/**
 * Registers a cleanup callback invoked whenever the active Firebase project switches.
 */
export function registerProjectScopedCleanup(callback: ProjectCleanupCallback): () => void {
  cleanupCallbacksRegistry.add(callback);
  return () => {
    cleanupCallbacksRegistry.delete(callback);
  };
}

/**
 * Returns the count of currently active project listeners (for QA & diagnostics).
 */
export function getActiveProjectListenerCount(): number {
  return activeListenersRegistry.size;
}

/**
 * Returns the current active project epoch counter (for diagnostics and QA verification).
 */
export function getActiveProjectEpoch(): number {
  return activeProjectEpoch;
}

function notifyProjectSwitch(prevProjectId: string, nextProjectId: string): void {
  activeProjectEpoch += 1;

  for (const [id, unsub] of Array.from(activeListenersRegistry.entries())) {
    try {
      unsub();
    } catch (e) {
      console.warn(`[FirebaseConfig] Error unsubscribing listener ${id}:`, e);
    }
    activeListenersRegistry.delete(id);
  }

  for (const cb of Array.from(cleanupCallbacksRegistry)) {
    try {
      cb(prevProjectId, nextProjectId);
    } catch (e) {
      console.warn('[FirebaseConfig] Error in project cleanup callback:', e);
    }
  }

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('cisco-firebase-project-switched', {
          detail: { prevProjectId, nextProjectId, epoch: activeProjectEpoch },
        })
      );
      window.dispatchEvent(new CustomEvent('cisco-estimates-mirror-updated'));
    } catch {}
  }
}

/**
 * Computes a project-scoped localStorage key.
 * - For the default project, returns the baseKey (unless `forceScopedKey` is true).
 * - For any non-default custom project, returns `${baseKey}__proj_${scopeKey}` so caches never mix.
 */
export function getScopedStorageKey(
  baseKey: string,
  projectId?: string,
  forceScopedKey: boolean = false
): string {
  const isDef =
    projectId !== undefined ? isDefaultFirebaseProject(projectId) : isDefaultFirebaseProject();
  if (!forceScopedKey && isDef) {
    return baseKey;
  }
  const scopeKey = normalizeProjectScopeKey(projectId ?? getActiveFirebaseConfig().projectId);
  return `${baseKey}__proj_${scopeKey}`;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined') {
      const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      const ls =
        desc && 'value' in desc
          ? desc.value
          : (globalThis as { localStorage?: Storage }).localStorage;
      if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function') {
        return ls as Storage;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Reads a value from project-scoped localStorage without destructive re-attribution.
 * - Default project reads the legacy `baseKey` (and falls back to explicit `__proj_<default>` if present).
 * - Non-default projects read ONLY their isolated `${baseKey}__proj_${scopeKey}`.
 */
export function readProjectScopedStorage(baseKey: string, projectId?: string): string | null {
  try {
    const storage = getSafeStorage();
    if (!storage) return null;
    const isDef =
      projectId !== undefined ? isDefaultFirebaseProject(projectId) : isDefaultFirebaseProject();
    const scopeKey = normalizeProjectScopeKey(projectId ?? getActiveFirebaseConfig().projectId);
    const explicitScopedKey = `${baseKey}__proj_${scopeKey}`;
    if (isDef) {
      return storage.getItem(baseKey) ?? storage.getItem(explicitScopedKey);
    }
    return storage.getItem(explicitScopedKey);
  } catch {
    return null;
  }
}

/**
 * Writes a value to project-scoped localStorage.
 * - Default project writes to `baseKey` (preserving 100% compatibility with legacy readers).
 * - Non-default projects write ONLY to `${baseKey}__proj_${scopeKey}`, leaving default project data untouched.
 */
export function writeProjectScopedStorage(
  baseKey: string,
  value: string,
  projectId?: string
): void {
  try {
    const storage = getSafeStorage();
    if (!storage) return;
    const isDef =
      projectId !== undefined ? isDefaultFirebaseProject(projectId) : isDefaultFirebaseProject();
    const scopeKey = normalizeProjectScopeKey(projectId ?? getActiveFirebaseConfig().projectId);
    const explicitScopedKey = `${baseKey}__proj_${scopeKey}`;
    if (isDef) {
      storage.setItem(baseKey, value);
    } else {
      storage.setItem(explicitScopedKey, value);
    }
  } catch {}
}

/**
 * Removes a key from project-scoped localStorage (cleaning both legacy baseKey and explicit scoped key for default).
 */
export function removeProjectScopedStorage(baseKey: string, projectId?: string): void {
  try {
    const storage = getSafeStorage();
    if (!storage) return;
    const isDef =
      projectId !== undefined ? isDefaultFirebaseProject(projectId) : isDefaultFirebaseProject();
    const scopeKey = normalizeProjectScopeKey(projectId ?? getActiveFirebaseConfig().projectId);
    const explicitScopedKey = `${baseKey}__proj_${scopeKey}`;
    if (isDef) {
      storage.removeItem(baseKey);
    }
    storage.removeItem(explicitScopedKey);
  } catch {}
}

export function saveActiveFirebaseConfig(config: FirebaseCustomConfig) {
  const prevConfig = getActiveFirebaseConfig();
  const prevFingerprint = computeFirebaseConfigFingerprint(prevConfig);
  const nextFingerprint = computeFirebaseConfigFingerprint(config);

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY_CUSTOM_CONFIG, JSON.stringify(config));
    }
  } catch {}

  firebaseAppInstance = null;
  firestoreDbInstance = null;
  activeConfigFingerprint = null;

  if (prevFingerprint !== nextFingerprint) {
    notifyProjectSwitch(prevConfig.projectId || 'default_local', config.projectId || 'default_local');
  }
}

export function resetToDefaultFirebaseConfig() {
  const prevConfig = getActiveFirebaseConfig();
  const prevFingerprint = computeFirebaseConfigFingerprint(prevConfig);
  const envConfig = getEnvFirebaseConfig();
  const nextFingerprint = computeFirebaseConfigFingerprint(envConfig);

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY_CUSTOM_CONFIG);
    }
  } catch {}

  firebaseAppInstance = null;
  firestoreDbInstance = null;
  activeConfigFingerprint = null;

  if (prevFingerprint !== nextFingerprint) {
    notifyProjectSwitch(
      prevConfig.projectId || 'default_local',
      envConfig.projectId || 'default_local'
    );
  }
}

export function getFirestoreInstance(): {
  db: Firestore | null;
  isReady: boolean;
  error: string | null;
  projectId?: string;
  epoch?: number;
} {
  try {
    const config = getActiveFirebaseConfig();
    if (!config.projectId || !config.apiKey) {
      return {
        db: null,
        isReady: false,
        error: 'Credenciales de Firebase no configuradas en variables de entorno.',
        projectId: config.projectId,
        epoch: activeProjectEpoch,
      };
    }

    const fingerprint = computeFirebaseConfigFingerprint(config);
    if (firestoreDbInstance && activeConfigFingerprint === fingerprint) {
      return {
        db: firestoreDbInstance,
        isReady: true,
        error: null,
        projectId: config.projectId,
        epoch: activeProjectEpoch,
      };
    }

    const cached = projectInstancesByFingerprint.get(fingerprint);
    if (cached) {
      firebaseAppInstance = cached.app;
      firestoreDbInstance = cached.db;
      activeConfigFingerprint = fingerprint;
      return {
        db: firestoreDbInstance,
        isReady: true,
        error: null,
        projectId: config.projectId,
        epoch: activeProjectEpoch,
      };
    }

    const scopeKey = normalizeProjectScopeKey(config.projectId);
    const appName = isDefaultFirebaseProject(config.projectId)
      ? '[DEFAULT]'
      : `cisco-automated-proj-${scopeKey}`;

    const existingApps = getApps();
    const matchingApp = existingApps.find((a) => a.name === appName);

    firebaseAppInstance = matchingApp
      ? matchingApp
      : appName === '[DEFAULT]'
      ? initializeApp(config)
      : initializeApp(config, appName);

    firestoreDbInstance = getFirestore(firebaseAppInstance);
    activeConfigFingerprint = fingerprint;
    projectInstancesByFingerprint.set(fingerprint, {
      app: firebaseAppInstance,
      db: firestoreDbInstance,
      config,
    });

    return {
      db: firestoreDbInstance,
      isReady: true,
      error: null,
      projectId: config.projectId,
      epoch: activeProjectEpoch,
    };
  } catch (err: any) {
    console.warn('[Firebase Cloud Layer Note]: Initializing Firestore fallback:', err?.message || err);
    return {
      db: null,
      isReady: false,
      error: err?.message || 'Error inicializando Firestore',
      epoch: activeProjectEpoch,
    };
  }
}

export function getFirebaseAuthInstance(): Auth | null {
  try {
    if (!firebaseAppInstance) {
      getFirestoreInstance();
    }
    if (!firebaseAppInstance) return null;
    return getAuth(firebaseAppInstance);
  } catch {
    return null;
  }
}

export async function signInFirebaseWithCustomToken(customToken: string): Promise<boolean> {
  if (!customToken || !customToken.trim()) return false;
  try {
    const auth = getFirebaseAuthInstance();
    if (!auth) return false;
    await signInWithCustomToken(auth, customToken.trim());
    return true;
  } catch (err: any) {
    console.warn('[Firebase Auth] Error aplicando Custom Token:', err?.message || err);
    return false;
  }
}

export async function signOutFirebaseAuth(): Promise<void> {
  try {
    const auth = getFirebaseAuthInstance();
    if (auth?.currentUser) {
      await signOut(auth);
    }
  } catch {}
}

export interface FirebaseAuthDiagnostics {
  uid: string;
  role: string;
  admin: boolean;
  hasClaims: boolean;
  matchesExpected: boolean;
}

export async function getFirebaseAuthDiagnostics(
  expectedUsername?: string
): Promise<FirebaseAuthDiagnostics> {
  try {
    const auth = getFirebaseAuthInstance();
    if (!auth?.currentUser) {
      return { uid: '', role: '', admin: false, hasClaims: false, matchesExpected: false };
    }
    const uid = (auth.currentUser.uid || '').trim().toLowerCase();
    const expected = (expectedUsername || '').trim().toLowerCase();
    const matchesExpected = !expected || uid === expected;
    const tokenRes = await auth.currentUser.getIdTokenResult(false).catch(() => null);
    const claims = (tokenRes?.claims || {}) as Record<string, any>;
    const role = typeof claims.role === 'string' ? claims.role.trim() : '';
    const admin = claims.admin === true || role.toLowerCase() === 'admin' || role.toLowerCase() === 'administrador';
    const hasClaims = Boolean(role || claims.admin === true || claims.username);
    return { uid, role, admin, hasClaims, matchesExpected };
  } catch {
    return { uid: '', role: '', admin: false, hasClaims: false, matchesExpected: false };
  }
}

let pendingAuthEnsurePromise: Promise<boolean> | null = null;

/**
 * Ensures Firebase Auth has completed initial persistence hydration (`authStateReady`)
 * and silently refreshes Firebase Custom Token via Edge session if `currentUser` is null,
 * mismatched, missing claims, or expired (`forceRefresh`).
 */
export async function ensureFirebaseAuthSession(
  options?: boolean | { forceRefresh?: boolean; expectedUsername?: string }
): Promise<boolean> {
  const forceRefresh =
    typeof options === 'boolean' ? options : Boolean(options?.forceRefresh);
  const expectedUsername =
    typeof options === 'object' && options?.expectedUsername
      ? options.expectedUsername.trim().toLowerCase()
      : '';

  const auth = getFirebaseAuthInstance();
  if (!auth) return false;

  if (pendingAuthEnsurePromise && !forceRefresh) {
    return pendingAuthEnsurePromise;
  }

  const runEnsure = async (): Promise<boolean> => {
    try {
      const anyAuth = auth as any;
      if (typeof anyAuth.authStateReady === 'function') {
        await anyAuth.authStateReady();
      }

      const currentUid = (auth.currentUser?.uid || '').trim().toLowerCase();
      const isUserMismatch = Boolean(
        expectedUsername && currentUid && currentUid !== expectedUsername
      );

      let hasValidClaims = false;
      if (auth.currentUser && !isUserMismatch) {
        const tokenRes = await auth.currentUser.getIdTokenResult(false).catch(() => null);
        const claims = (tokenRes?.claims || {}) as Record<string, any>;
        hasValidClaims = Boolean(claims.role || claims.admin === true || claims.username);
        if (!forceRefresh && hasValidClaims) {
          return true;
        }
      }

      if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        return Boolean(auth.currentUser && !isUserMismatch && hasValidClaims);
      }

      let edgeToken = '';
      let edgeHeaders: Record<string, string> = {};
      try {
        const raw =
          typeof sessionStorage !== 'undefined'
            ? sessionStorage.getItem('cisco_edge_session_v1')
            : null;
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.token && Number(parsed.expiresAt) > Date.now() + 30_000) {
            edgeToken = String(parsed.token);
            edgeHeaders = { 'X-Session-Token': edgeToken };
          }
        }
      } catch {}

      if (!window.location?.protocol?.startsWith('http')) {
        const pyApi = (window as any).pywebview?.api;
        if (edgeToken && pyApi && typeof pyApi.refresh_firebase_token === 'function') {
          const pyRes: any = await pyApi.refresh_firebase_token(edgeToken).catch(() => null);
          if (pyRes?.success && pyRes?.firebaseCustomToken) {
            return await signInFirebaseWithCustomToken(pyRes.firebaseCustomToken);
          }
        }
        if (auth.currentUser && !isUserMismatch && hasValidClaims) {
          try {
            await auth.currentUser.getIdToken(true);
            return true;
          } catch {}
        }
        return Boolean(auth.currentUser && !isUserMismatch && hasValidClaims);
      }

      const res = await fetch(resolveEdgeApiUrl('/api/session-auth'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...edgeHeaders },
        body: JSON.stringify({ action: 'firebase_token' }),
      }).catch(() => null);

      if (res && res.ok) {
        const data: any = await res.json().catch(() => null);
        if (data?.success && data?.firebaseCustomToken) {
          return await signInFirebaseWithCustomToken(data.firebaseCustomToken);
        }
      }

      if (auth.currentUser && !isUserMismatch) {
        try {
          await auth.currentUser.getIdToken(true);
          const refreshedRes = await auth.currentUser.getIdTokenResult(false).catch(() => null);
          const refreshedClaims = (refreshedRes?.claims || {}) as Record<string, any>;
          return Boolean(
            refreshedClaims.role || refreshedClaims.admin === true || refreshedClaims.username
          );
        } catch {
          return false;
        }
      }
      return false;
    } catch {
      return false;
    }
  };

  if (forceRefresh) {
    return runEnsure();
  }

  pendingAuthEnsurePromise = runEnsure().finally(() => {
    pendingAuthEnsurePromise = null;
  });

  return pendingAuthEnsurePromise;
}