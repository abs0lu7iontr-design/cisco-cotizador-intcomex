// ============================================================================
// CISCO AUTOMATED - CENTRALIZED RBAC & PRIVACY ACCESS CONTROL
// Unifica la evaluación de roles (admin / pm / preventa / standard / viewer)
// y privacidad de Estimates (isLocalOnly estrictamente propietario + isRestricted).
// ============================================================================

export interface AccessUserLike {
  username?: string | null;
  role?: string | null;
  is_admin?: boolean | null;
}

export interface AccessEstimateLike {
  creator?: string | { username?: string | null } | null;
  isLocalOnly?: boolean | null;
  storageScope?: string | null;
  privacyLevel?: string | null;
  isRestricted?: boolean | null;
  allowedUsers?: string[] | null;
}

export function normalizeUserRole(role?: string | null): string {
  const clean = String(role || '').trim().toLowerCase();
  if (clean === 'administrador') return 'admin';
  return clean;
}

export function isAdminRole(user?: AccessUserLike | null): boolean {
  if (!user) return false;
  if (user.is_admin === true) return true;
  return normalizeUserRole(user.role) === 'admin';
}

export function isViewerRole(user?: AccessUserLike | null): boolean {
  if (!user) return false;
  if (isAdminRole(user)) return false;
  return normalizeUserRole(user.role) === 'viewer';
}

export function canWrite(user?: AccessUserLike | null): boolean {
  if (!user) return false;
  return !isViewerRole(user);
}

/**
 * Determina si `user` tiene permiso para ver/abrir el contenido completo de un Estimate.
 * Reglas:
 * 1. `isLocalOnly` ("100% Confidencial - Solo en este PC"): SOLO el propietario (`creator`)
 *    puede acceder (ni otros usuarios en el mismo PC ni administradores ajenos si hay creador).
 * 2. `isRestricted`: propietario, administrador o usuarios explícitamente en `allowedUsers`.
 * 3. Público: cualquier usuario autenticado.
 */
export function canUserAccessEstimate(
  est?: AccessEstimateLike | null,
  user?: AccessUserLike | null
): boolean {
  if (!est) return false;
  const userName = String(user?.username || '').trim().toLowerCase();
  const rawCreator =
    typeof est.creator === 'string'
      ? est.creator
      : est.creator && typeof est.creator === 'object'
        ? est.creator.username
        : '';
  const creator = String(rawCreator || '').trim().toLowerCase();
  const isOwner = Boolean(userName && creator && userName === creator);

  const isLocalOnly = Boolean(
    est.isLocalOnly || est.storageScope === 'local_only' || est.privacyLevel === 'local_only'
  );
  if (isLocalOnly) {
    if (!creator) return Boolean(userName);
    return isOwner;
  }

  const isRestricted = Boolean(est.isRestricted || est.privacyLevel === 'restricted');
  if (isRestricted) {
    if (isOwner || isAdminRole(user)) return true;
    const allowed = Array.isArray(est.allowedUsers)
      ? est.allowedUsers.map((u) => String(u || '').trim().toLowerCase())
      : [];
    return Boolean(userName && allowed.includes(userName));
  }

  return true;
}
