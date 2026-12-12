// ============================================================================
// CISCO AUTOMATED v2.37.0 - STRUCTURED OBSERVABILITY & TELEMETRY LOGGER
// Reemplaza bloques `catch {}` silenciosos por trazas estructuradas consultables
// desde Salud del Sistema (HealthDashboardView) sin exponer secretos/API keys.
// ============================================================================

export type TelemetryLevel = 'info' | 'warn' | 'error';

export interface TelemetryEvent {
  id: string;
  timestamp: string;
  level: TelemetryLevel;
  module: string;
  message: string;
  detail?: string;
}

const MAX_TELEMETRY_EVENTS = 200;
const SENSITIVE_KEY_PATTERN = /(AIza[0-9A-Za-z_-]{10,}|AQ\.[0-9A-Za-z._-]{10,}|sk-[a-zA-Z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]{12,})/g;

const telemetryBuffer: TelemetryEvent[] = [];
const listeners = new Set<() => void>();
let cachedSnapshot: readonly TelemetryEvent[] = [];

function redactSensitive(input: string): string {
  return String(input || '').replace(SENSITIVE_KEY_PATTERN, '[REDACTED]');
}

function notifyListeners(): void {
  cachedSnapshot = [...telemetryBuffer];
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Never cascade listener errors
    }
  });
}

export function logTelemetry(
  level: TelemetryLevel,
  module: string,
  message: string,
  errorOrDetail?: unknown
): TelemetryEvent {
  let detailStr: string | undefined;
  if (errorOrDetail instanceof Error) {
    detailStr = redactSensitive(`${errorOrDetail.name}: ${errorOrDetail.message}`);
  } else if (errorOrDetail !== undefined && errorOrDetail !== null) {
    try {
      detailStr = redactSensitive(
        typeof errorOrDetail === 'string' ? errorOrDetail : JSON.stringify(errorOrDetail).slice(0, 320)
      );
    } catch {
      detailStr = redactSensitive(String(errorOrDetail));
    }
  }

  const event: TelemetryEvent = {
    id: `tel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    level,
    module: module || 'core',
    message: redactSensitive(message),
    detail: detailStr,
  };

  telemetryBuffer.unshift(event);
  if (telemetryBuffer.length > MAX_TELEMETRY_EVENTS) {
    telemetryBuffer.length = MAX_TELEMETRY_EVENTS;
  }
  notifyListeners();

  if (level === 'error' && typeof console !== 'undefined' && typeof console.error === 'function') {
    console.error(`[${event.module}] ${event.message}`, event.detail || '');
  } else if (level === 'warn' && typeof console !== 'undefined' && typeof console.warn === 'function') {
    console.warn(`[${event.module}] ${event.message}`, event.detail || '');
  }

  return event;
}

export function getTelemetryEvents(): readonly TelemetryEvent[] {
  return cachedSnapshot;
}

export function clearTelemetryEvents(): void {
  telemetryBuffer.length = 0;
  notifyListeners();
}

export function subscribeTelemetry(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getTelemetrySummary(): {
  total: number;
  errors: number;
  warnings: number;
  lastError: TelemetryEvent | null;
} {
  let errors = 0;
  let warnings = 0;
  let lastError: TelemetryEvent | null = null;
  for (const ev of telemetryBuffer) {
    if (ev.level === 'error') {
      errors++;
      if (!lastError) lastError = ev;
    } else if (ev.level === 'warn') {
      warnings++;
    }
  }
  return { total: telemetryBuffer.length, errors, warnings, lastError };
}
