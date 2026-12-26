// ============================================================================
// CISCO AUTOMATED - AVISO DE PRIVACIDAD Y GOBERNANZA DE DATOS (CHILE)
// Neutral disclosure aligned with Ley N° 19.628, Ley N° 21.719 (oct. 2027 via
// Ley N° 21.855), Ley N° 21.663, Ley N° 21.459, Ley N° 21.595, Ley N° 19.799
// y Código Tributario / Ley N° 21.713 (6 años).
// ============================================================================

import React, { useRef } from 'react';
import { ShieldCheck, X, Globe, Clock, Scale, Lock } from 'lucide-react';
import { useAccessibleModal } from '../utils/useAccessibleModal';
import { CHILE_DATA_CLASSIFICATION_MATRIX } from '../core/governance/chileCompliance';

interface PrivacyNoticeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PrivacyNoticeModal: React.FC<PrivacyNoticeModalProps> = ({ isOpen, onClose }) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const { dialogProps, titleId } = useAccessibleModal<HTMLDivElement>({
    isOpen,
    onClose,
    initialFocusRef: closeRef,
  });

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-fadeIn">
      <div
        {...dialogProps}
        className="w-full max-w-3xl max-h-[88dvh] overflow-y-auto custom-scrollbar my-auto bg-slate-900 border border-slate-700 rounded-3xl p-4 sm:p-7 shadow-2xl space-y-5 text-slate-200 text-xs pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 id={titleId} className="text-base font-black text-white">
                Aviso de Privacidad y Gobernanza de Datos (Chile)
              </h2>
              <p className="text-[11px] text-slate-400">
                Información transparente sobre tratamiento, resguardo, plazos y derechos del titular.
              </p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Cerrar aviso de privacidad"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
            <div className="font-bold text-indigo-300 flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5" /> Marco Legal Aplicable
            </div>
            <p className="text-slate-300 leading-relaxed">
              Tratamiento sujeto a la <strong>Ley N° 19.628</strong> vigente y en adecuación a la{' '}
              <strong>Ley N° 21.719</strong> (vigencia 15 oct. 2027 según <strong>Ley N° 21.855</strong>).
              Controles de ciberseguridad, delito informático y prevención alineados con{' '}
              <strong>Ley N° 21.663</strong>, <strong>Ley N° 21.459</strong> y <strong>Ley N° 21.595</strong>.
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
            <div className="font-bold text-emerald-300 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" /> Conservación y Validez Electrónica
            </div>
            <p className="text-slate-300 leading-relaxed">
              Las cotizaciones aceptadas por correo con código OTP constituyen{' '}
              <strong>Firma Electrónica Simple (Ley N° 19.799)</strong> con huella de integridad SHA-256.
              Los respaldos comerciales asociados a ventas y auditoría se conservan por{' '}
              <strong>6 años</strong> conforme al Código Tributario y la <strong>Ley N° 21.713</strong>.
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
            <div className="font-bold text-cyan-300 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" /> Transferencias Internacionales
            </div>
            <p className="text-slate-300 leading-relaxed">
              Algunos procesos utilizan infraestructura cloud regional/internacional, correo transaccional,
              seguimiento logístico y motores de extracción técnica bajo cifrado en tránsito (TLS),
              minimización de datos (sin RUT, correos ni teléfonos en extracción técnica) y contratos de encargo.
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
            <div className="font-bold text-amber-300 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" /> Derechos de Titulares (ARCOP+)
            </div>
            <p className="text-slate-300 leading-relaxed">
              Puedes solicitar <strong>acceso, rectificación, supresión, oposición, portabilidad o bloqueo</strong>{' '}
              a través del canal oficial corporativo de Privacidad/Legal (plazo de referencia: 30 días corridos).
              Las solicitudes sujetas a deber tributario de 6 años quedan bloqueadas y restringidas, no destruidas.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="font-bold text-white text-xs uppercase tracking-wider">
            Matriz de Clasificación y Retención
          </h3>
          <div className="overflow-x-auto rounded-2xl border border-slate-800">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-2">Flujo</th>
                  <th className="px-3 py-2">Clasificación</th>
                  <th className="px-3 py-2">Retención</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {CHILE_DATA_CLASSIFICATION_MATRIX.map((row) => (
                  <tr key={row.flow}>
                    <td className="px-3 py-2 font-semibold text-slate-200">{row.flow}</td>
                    <td className="px-3 py-2 text-slate-300">{row.classification}</td>
                    <td className="px-3 py-2 text-slate-400">{row.retentionLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
};
