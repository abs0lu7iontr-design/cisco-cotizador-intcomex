// ============================================================================
// CISCO AUTOMATED - MOBILE & SELF-SERVICE INCIDENT REPORT MODAL
// Permite a cualquier usuario autenticado reportar de inmediato extravío/robo
// de equipo móvil, sospecha de acceso indebido o phishing (Ley N° 21.663 / ANCI:
// alerta temprana 3 h, reporte técnico 72 h, informe final 15 días corridos),
// y cerrar sesión en todos sus dispositivos activos con un toque.
// ============================================================================

import React, { useEffect, useRef, useState } from 'react';
import { ShieldAlert, Smartphone, LogOut, X, CheckCircle2, Loader2, AlertTriangle } from 'lucide-react';
import { useAccessibleModal } from '../utils/useAccessibleModal';
import { getEdgeSessionHeaders } from '../modules/security/edgeSessionService';
import { resolveEdgeApiUrl } from '../utils/edgeCors';

interface MobileIncidentReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRevokeAllSessions: () => Promise<void>;
}

const INCIDENT_CATEGORIES = [
  { id: 'lost_device', label: 'Extravío o robo de teléfono / equipo' },
  { id: 'unauthorized_access', label: 'Sospecha de acceso no autorizado' },
  { id: 'data_exposure', label: 'Envío o exposición accidental de datos' },
  { id: 'phishing_malware', label: 'Phishing, correo sospechoso o malware' },
  { id: 'other', label: 'Otro incidente de seguridad' },
] as const;

function formatLocalDatetimeNow(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export const MobileIncidentReportModal: React.FC<MobileIncidentReportModalProps> = ({
  isOpen,
  onClose,
  onRevokeAllSessions,
}) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const { dialogProps, titleId } = useAccessibleModal<HTMLDivElement>({
    isOpen,
    onClose,
    initialFocusRef: closeRef,
  });

  const [category, setCategory] = useState<string>('lost_device');
  const [detectedAt, setDetectedAt] = useState<string>(() => formatLocalDatetimeNow());
  const [summary, setSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [receipt, setReceipt] = useState<{
    caseId: string;
    earlyWarningAt: string;
    technicalUpdateAt: string;
    finalReportAt: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setReceipt(null);
      setErrorMsg('');
      setSummary('');
      setCategory('lost_device');
      setDetectedAt(formatLocalDatetimeNow());
      setSubmitting(false);
      setRevoking(false);
    } else {
      setReceipt(null);
      setErrorMsg('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = summary.trim();
    if (clean.length < 10) {
      setErrorMsg('Describe brevemente el incidente (mínimo 10 caracteres, sin contraseñas).');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      const parsedMs = detectedAt ? Date.parse(detectedAt) : Date.now();
      const detectedIso = Number.isFinite(parsedMs) ? new Date(parsedMs).toISOString() : new Date().toISOString();
      const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
      let ok = false;
      let data: any = null;
      if (typeof window !== 'undefined' && !window.location?.protocol?.startsWith('http') && pyApi && typeof pyApi.edge_cloud_db_action === 'function') {
        const { getEdgeSessionToken } = await import('../modules/security/edgeSessionService');
        data = await pyApi.edge_cloud_db_action(
          JSON.stringify({
            action: 'report_security_incident',
            category,
            detectedAt: detectedIso,
            summary: clean,
          }),
          getEdgeSessionToken() || ''
        );
        ok = Boolean(data?.success);
      } else {
        const res = await fetch(resolveEdgeApiUrl('/api/cloud-db'), {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...getEdgeSessionHeaders(),
          },
          body: JSON.stringify({
            action: 'report_security_incident',
            category,
            detectedAt: detectedIso,
            summary: clean,
          }),
        });
        data = await res.json().catch(() => null);
        ok = res.ok && Boolean(data?.success);
      }
      if (!ok || !data?.success) {
        setErrorMsg(data?.error || 'No se pudo registrar el incidente en el servidor. Avisa directamente a Seguridad TI.');
        return;
      }
      setReceipt({
        caseId: data.caseId,
        earlyWarningAt: data.earlyWarningAt,
        technicalUpdateAt: data.technicalUpdateAt,
        finalReportAt: data.finalReportAt,
      });
      setSummary('');
    } catch {
      setErrorMsg('Sin conexión para enviar el reporte. Activa conexión y reintenta o avisa a Seguridad TI.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGlobalSignout = async () => {
    setRevoking(true);
    setErrorMsg('');
    try {
      await onRevokeAllSessions();
      onClose();
    } catch {
      setErrorMsg('No se pudo completar el cierre en todos los dispositivos.');
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-fadeIn">
      <div
        {...dialogProps}
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto custom-scrollbar my-auto bg-slate-900 border border-slate-700 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 text-xs text-slate-200 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 id={titleId} className="text-base font-black text-white">
                Seguridad e Incidentes (ANCI)
              </h2>
              <p className="text-[11px] text-slate-400">
                Reporte temprano conforme a Ley N° 21.663 (3h / 72h / 15d).
              </p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Cerrar reporte de incidentes"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Immediate Global Sign-Out / Lost Device Control */}
        <div className="p-3.5 rounded-2xl bg-rose-950/35 border border-rose-500/40 space-y-2">
          <div className="flex items-center gap-2 font-bold text-rose-200">
            <Smartphone className="w-4 h-4 shrink-0" />
            <span>¿Extraviaste tu teléfono o equipo?</span>
          </div>
          <p className="text-[11px] text-rose-100/80 leading-relaxed">
            Cierra inmediatamente todas las sesiones abiertas en otros navegadores y borra los accesos locales de este dispositivo.
          </p>
          <button
            type="button"
            disabled={revoking}
            onClick={() => void handleGlobalSignout()}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            {revoking ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
            <span>Cerrar sesión en todos mis dispositivos</span>
          </button>
        </div>

        {receipt ? (
          <div className="p-4 rounded-2xl bg-emerald-950/50 border border-emerald-500/40 space-y-2 text-emerald-100">
            <div className="flex items-center gap-2 font-bold text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Incidente registrado correctamente</span>
            </div>
            <p className="font-mono text-[11px]">ID Caso: {receipt.caseId}</p>
            <ul className="space-y-1 text-[11px] text-emerald-200/90">
              <li>• Alerta temprana (3 h): <strong className="font-mono">{receipt.earlyWarningAt.slice(0, 16).replace('T', ' ')} UTC</strong></li>
              <li>• Reporte técnico (72 h): <strong className="font-mono">{receipt.technicalUpdateAt.slice(0, 16).replace('T', ' ')} UTC</strong></li>
              <li>• Informe final (15 d): <strong className="font-mono">{receipt.finalReportAt.slice(0, 10)}</strong></li>
            </ul>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] mt-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
            >
              Finalizar
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">Tipo de incidente</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-slate-950 border border-slate-700 px-3 text-base sm:text-xs text-white"
              >
                {INCIDENT_CATEGORIES.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">Momento de detección</span>
              <input
                type="datetime-local"
                value={detectedAt}
                onChange={(e) => setDetectedAt(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-slate-950 border border-slate-700 px-3 text-base sm:text-xs text-white"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                Resumen breve (no incluyas contraseñas ni RUT)
              </span>
              <textarea
                rows={3}
                maxLength={300}
                required
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Ej.: Extravié el celular corporativo con sesión abierta alrededor de las 14:30..."
                className="w-full rounded-xl bg-slate-950 border border-slate-700 p-3 text-base sm:text-xs text-white placeholder-slate-500"
              />
              <span className="block text-right text-[10px] text-slate-500">{summary.length}/300</span>
            </label>

            {errorMsg && (
              <div role="alert" className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || summary.trim().length < 10}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldAlert className="w-4 h-4" />}
                <span>Enviar reporte a Seguridad</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
