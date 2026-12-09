type SaveResult = {
  success: boolean;
  syncStatus?: 'SYNCED' | 'PENDING_SYNC' | 'UNCERTAIN_COMMIT' | 'LOCAL_ONLY';
  versionTag?: string;
  error?: string;
};

export function estimateSaveFeedback(result: SaveResult, options: {
  version: string;
  restricted?: boolean;
  privateLocal?: boolean;
}): { kind: 'synced' | 'local' | 'queued' | 'error'; message: string } {
  const version = result.versionTag || options.version;
  switch (result.syncStatus) {
    case 'SYNCED':
      if (!result.success) break;
      return {
        kind: 'synced',
        message: options.restricted
          ? `Cotización guardada en Firestore (${version}) con acceso restringido.`
          : `Cotización guardada en Firestore (${version}) y disponible para el equipo.`,
      };
    case 'PENDING_SYNC':
      return {
        kind: 'queued',
        message: result.error || `Cotización guardada en este PC (${version}). La sincronización está pendiente.`,
      };
    case 'UNCERTAIN_COMMIT':
      return {
        kind: 'queued',
        message: `Se conserva la copia local (${version}). Firestore aún no confirmó el guardado.`,
      };
    case 'LOCAL_ONLY':
      if (result.success && options.privateLocal) {
        return { kind: 'local', message: `Cotización privada guardada en este PC (${version}).` };
      }
      return {
        kind: 'error',
        message: result.error || `La cotización quedó en este PC (${version}). Firestore no confirmó el guardado.`,
      };
  }
  return { kind: 'error', message: result.error || 'No se pudo confirmar dónde quedó guardada la cotización.' };
}
