// ============================================================================
// CISCO AUTOMATED - DESKTOP PYWEBVIEW BRIDGE SERVICE
// Capa unificada y tipada para comunicarse con el entorno de escritorio Python/PyWebView
// ============================================================================

import { APP_VERSION, isNewerVersion } from './appVersion';
import { isTauriRuntime } from '../utils/edgeCors';

export interface DesktopFileOpenResult {
  success: boolean;
  buffer?: ArrayBuffer;
  filename?: string;
  partner?: string;
  client?: string;
  storedFilepath?: string;
  error?: string;
}

export interface DesktopFileSaveResult {
  success: boolean;
  filePath?: string;
  folder?: string;
  month?: string;
  filename?: string;
  cancelled?: boolean;
  error?: string;
}

/**
 * Retorna true si la aplicación se está ejecutando dentro del contenedor de escritorio PyWebView (.exe).
 */
export function isDesktopApp(): boolean {
  return typeof window !== 'undefined' && Boolean((window as any).pywebview?.api);
}

/**
 * Acceso directo y seguro al objeto API expuesto por Python en PyWebView.
 */
export function getDesktopApi(): any | null {
  if (typeof window === 'undefined') return null;
  return (window as any).pywebview?.api || null;
}

/**
 * Abre el selector nativo de archivos de Windows/PyWebView y convierte
 * la respuesta (base64 o bytes) en un ArrayBuffer nativo listo para ExcelJS.
 */
export async function openDesktopFileDialog(): Promise<DesktopFileOpenResult | null> {
  const api = getDesktopApi();
  if (!api || typeof api.open_file_dialog !== 'function') {
    return null;
  }

  try {
    const res = await api.open_file_dialog();
    if (!res) {
      return null;
    }
    if (!res.success) {
      return { success: false, error: res?.error || 'Apertura cancelada' };
    }

    let buffer: ArrayBuffer;
    if (res.file_base64) {
      const binaryStr = atob(res.file_base64);
      const len = binaryStr.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      buffer = bytes.buffer;
    } else if (res.file_bytes && Array.isArray(res.file_bytes)) {
      buffer = new Uint8Array(res.file_bytes).buffer;
    } else {
      return { success: false, error: 'Formato de archivo no reconocido' };
    }

    return {
      success: true,
      buffer,
      filename: res.filename || 'cotizacion.xlsx',
      partner: res.partner,
      client: res.client,
      storedFilepath: res.stored_filepath || res.storedFilepath,
    };
  } catch (err: any) {
    console.error('[DesktopBridge] Error en openDesktopFileDialog:', err);
    return {
      success: false,
      error: err?.message || 'Error al invocar diálogo de archivos',
    };
  }
}

function uint8ToBase64(uint8: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < uint8.length; i += CHUNK_SIZE) {
    const sub = uint8.subarray(i, Math.min(i + CHUNK_SIZE, uint8.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

/**
 * Guarda un archivo Excel directamente en el disco mediante el diálogo nativo de PyWebView.
 */
export async function saveDesktopExcelFile(
  filename: string,
  buffer: ArrayBuffer | Uint8Array
): Promise<DesktopFileSaveResult> {
  const api = getDesktopApi();
  if (!api || typeof api.download_excel_file !== 'function') {
    return { success: false, error: 'Puente desktop no disponible' };
  }

  try {
    const uint8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const payload = `b64:${uint8ToBase64(uint8)}`;
    const res = await api.download_excel_file(filename, payload);
    return {
      success: Boolean(res?.success),
      filePath: res?.filepath || res?.file_path,
      folder: res?.folder,
      cancelled: Boolean(res?.cancelled),
      error: res?.error,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Error guardando archivo en Desktop',
    };
  }
}

/**
 * Guarda cualquier archivo binario (.pdf, .pptx, .xlsx, .csv) mediante el diálogo nativo de PyWebView.
 */
export async function saveDesktopBinaryFile(
  filename: string,
  buffer: ArrayBuffer | Uint8Array,
  fileLabel?: string
): Promise<DesktopFileSaveResult> {
  const api = getDesktopApi();
  if (!api) {
    return { success: false, error: 'Puente desktop no disponible' };
  }

  if (typeof api.save_binary_file === 'function') {
    try {
      const uint8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
      const payload = `b64:${uint8ToBase64(uint8)}`;
      const res = await api.save_binary_file(filename, payload, fileLabel || '');
      return {
        success: Boolean(res?.success),
        filePath: res?.filepath || res?.file_path,
        folder: res?.folder,
        cancelled: Boolean(res?.cancelled),
        error: res?.error,
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Error guardando archivo binario en Desktop',
      };
    }
  }

  if (filename.toLowerCase().endsWith('.xlsx')) {
    return saveDesktopExcelFile(filename, buffer);
  }

  return { success: false, error: 'Guardado nativo de archivos binarios no disponible en esta versión de Desktop' };
}

/**
 * Guarda el archivo cotizado en la estructura jerárquica corporativa de carpetas:
 * gravity_storage / [Partner] / [ClienteFinal] / [Mes] / [filename]
 */
export async function saveStructuredDesktopEstimate(
  partnerName: string,
  clientFinalName: string,
  filename: string,
  buffer: ArrayBuffer | Uint8Array
): Promise<DesktopFileSaveResult> {
  const api = getDesktopApi();
  if (!api || typeof api.save_estimate_structured !== 'function') {
    return { success: false, error: 'Puente desktop estructurado no disponible' };
  }

  try {
    const uint8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const payload = `b64:${uint8ToBase64(uint8)}`;
    const res = await api.save_estimate_structured(partnerName, clientFinalName, filename, payload);
    return {
      success: Boolean(res?.success),
      filePath: res?.filepath || res?.file_path,
      folder: res?.folder,
      month: res?.month,
      filename: res?.filename,
      cancelled: Boolean(res?.cancelled),
      error: res?.error,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Error guardando archivo estructurado en Desktop',
    };
  }
}

export interface DesktopSearchResult {
  filename: string;
  filepath: string;
  folder: string;
  partner?: string;
  client?: string;
  month?: string;
  size_bytes?: number;
  modified_at?: string;
}

export interface DesktopUpdateResult {
  success: boolean;
  has_update: boolean;
  current_version: string;
  latest_version: string;
  current_commit?: string;
  latest_commit?: string;
  current_timestamp?: string;
  latest_timestamp?: string;
  download_url?: string;
  fallback_url?: string;
  release_url: string;
  release_notes: string;
  channel?: string;
}

export interface DesktopApplyUpdateResult {
  success: boolean;
  reloaded_native?: boolean;
  message?: string;
  error?: string;
  target_path?: string;
  bytes_updated?: number;
}

/**
 * Abre el cliente nativo de correo (Outlook) con los parámetros especificados.
 */
export async function openDesktopEmailClient(
  recipient: string,
  cc: string = '',
  subject: string = '',
  body: string = ''
): Promise<boolean> {
  const api = getDesktopApi();
  if (api && typeof api.open_email_client === 'function') {
    try {
      const res = await api.open_email_client(recipient, cc, subject, body);
      return Boolean(res && res.success);
    } catch (e) {
      console.warn('[DesktopBridge] Error abriendo cliente de correo nativo:', e);
    }
  }
  return false;
}

/**
 * Busca cotizaciones en la estructura jerárquica gravity_storage y la base de datos local.
 */
export async function searchDesktopStorage(queryText: string): Promise<DesktopSearchResult[]> {
  const api = getDesktopApi();
  if (api && typeof api.search_storage === 'function') {
    try {
      const res = await api.search_storage(queryText);
      if (res && res.success && Array.isArray(res.results)) {
        return res.results;
      }
    } catch (e) {
      console.warn('[DesktopBridge] Error en búsqueda de archivos desktop:', e);
    }
  }
  return [];
}

/**
 * Comprueba si existe una versión más reciente de la aplicación (en Desktop vía Python o Web vía version.json).
 */
export async function checkDesktopUpdate(): Promise<DesktopUpdateResult | null> {
  const api = getDesktopApi();
  if (api && typeof api.check_for_updates === 'function') {
    try {
      const res = await api.check_for_updates();
      if (res && res.success) {
        return res;
      }
    } catch (e) {
      console.warn('[DesktopBridge] Error comprobando actualizaciones en desktop:', e);
    }
  }

  // Web / Tauri fallback: consultar version.json remoto (en Tauri ./version.json es el bundle estático empaquetado)
  if (typeof window !== 'undefined') {
    try {
      const versionUrl = isTauriRuntime()
        ? `https://develop.cisco-automated.pages.dev/version.json?t=${Date.now()}`
        : `./version.json?t=${Date.now()}`;
      const res = await fetch(versionUrl, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as any;
        const remoteVersion = String(data.version || APP_VERSION);
        const currentVersion = APP_VERSION;
        const currentCommit = String((window as any).__BUILD_INFO__?.git_commit || '');
        const remoteCommit = String(data.git_commit || '');
        const hasUpdate =
          isNewerVersion(remoteVersion, currentVersion) ||
          Boolean(remoteCommit && currentCommit && remoteCommit !== currentCommit);

        return {
          success: true,
          has_update: hasUpdate,
          current_version: currentVersion,
          latest_version: remoteVersion,
          current_commit: currentCommit || remoteCommit,
          latest_commit: remoteCommit,
          current_timestamp: (window as any).__BUILD_INFO__?.build_timestamp || '',
          latest_timestamp: data.build_timestamp || '',
          download_url: data.download_url,
          fallback_url: data.fallback_url,
          release_url: 'https://develop.cisco-automated.pages.dev',
          release_notes: data.release_notes || (hasUpdate ? 'Nueva actualización disponible en la nube.' : 'Aplicación web al día.'),
          channel: data.channel || 'develop',
        };
      }
    } catch (e) {
      console.warn('[DesktopBridge] Fallback web para version.json no disponible:', e);
    }
  }

  return null;
}

/**
 * Aplica la actualización en caliente en la aplicación de escritorio reemplazando index.html y recargando la vista.
 */
export async function applyDesktopUpdate(
  downloadUrl?: string,
  logoutAfterUpdate: boolean = false
): Promise<DesktopApplyUpdateResult> {
  const api = getDesktopApi();
  if (api && typeof api.apply_desktop_update === 'function') {
    try {
      const res = await api.apply_desktop_update(downloadUrl, logoutAfterUpdate);
      return res;
    } catch (e: any) {
      console.error('[DesktopBridge] Error en applyDesktopUpdate:', e);
      return { success: false, error: e?.message || 'Error al aplicar actualización' };
    }
  }
  return { success: false, error: 'Función de actualización automática nativa no disponible en este entorno' };
}

/**
 * Abre la carpeta contenedora en el Explorador de archivos de Windows.
 */
export async function openFolderInExplorer(folderPath: string): Promise<void> {
  const api = getDesktopApi();
  if (api && typeof api.open_folder_in_explorer === 'function' && folderPath) {
    try {
      await api.open_folder_in_explorer(folderPath);
    } catch (e) {
      console.warn('[DesktopBridge] No se pudo abrir la carpeta en Explorer:', e);
    }
  }
}

