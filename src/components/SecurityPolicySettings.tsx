// ============================================================================
// CISCO AUTOMATED - ADMIN 1-CLICK SECURITY POLICY CONTROLS
// Permite al Administrador habilitar o deshabilitar en 1 clic:
// - 2FA Global (incluyendo al propio administrador)
// - 2FA para Administradores dentro de Chile
// - 2FA para conexiones fuera de Chile
// - Verificación anti-bot (desafío de inicio de sesión)
// Todos los cambios se persisten en servidor y quedan auditados en bitácora MPD.
// ============================================================================

import React, { useEffect, useState } from 'react';
import { Shield, ShieldAlert, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  getAdminSecurityPolicy,
  updateAdminSecurityPolicy,
  type AdminSecurityPolicy,
} from '../modules/security/edgeSessionService';

interface ToggleRowProps {
  id: string;
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  warningWhenOff?: string;
  onToggle: () => void;
}

function ToggleRow({
  id,
  title,
  description,
  checked,
  disabled,
  warningWhenOff,
  onToggle,
}: ToggleRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-white">{title}</span>
          <span
            className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${
              checked
                ? 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                : 'bg-amber-950 text-amber-300 border-amber-600/50'
            }`}
          >
            {checked ? 'Activo' : 'Desactivado'}
          </span>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">{description}</p>
        {!checked && warningWhenOff && (
          <p className="text-[11px] text-amber-300 font-medium">{warningWhenOff}</p>
        )}
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        disabled={disabled}
        onClick={onToggle}
        className={`relative shrink-0 min-h-[44px] min-w-[60px] flex items-center justify-center rounded-xl transition cursor-pointer disabled:opacity-50 ${
          checked ? 'hover:bg-emerald-950/30' : 'hover:bg-slate-800/60'
        }`}
      >
        <span
          className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors ${
            checked
              ? 'bg-emerald-600 border-emerald-400/60'
              : 'bg-slate-800 border-slate-600'
          }`}
        >
          <span
            className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
              checked ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </span>
      </button>
    </div>
  );
}

export const SecurityPolicySettings: React.FC = () => {
  const [policy, setPolicy] = useState<AdminSecurityPolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg('');
    void getAdminSecurityPolicy()
      .then((res) => {
        if (!active) return;
        if (res.success && res.policy) {
          setPolicy(res.policy);
        } else {
          setErrorMsg(res.error || 'No se pudo cargar la política de acceso desde el servidor.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleToggle = async (
    key: 'global2FAEnabled' | 'require2FAForAdminsInChile' | 'require2FAOutsideChile' | 'turnstileEnabled'
  ) => {
    if (!policy || savingKey) return;
    const prev = policy;
    const nextValue = !policy[key];
    setPolicy({ ...policy, [key]: nextValue });
    setSavingKey(key);
    setErrorMsg('');
    setStatusMsg('');

    const res = await updateAdminSecurityPolicy({ [key]: nextValue });
    setSavingKey(null);
    if (!res.success || !res.policy) {
      setPolicy(prev);
      setErrorMsg(res.error || 'No se pudo guardar el cambio en el servidor.');
      return;
    }
    setPolicy(res.policy);
    setStatusMsg('Política de seguridad actualizada y registrada en auditoría.');
  };

  const hasReducedProtection = Boolean(
    policy && (!policy.global2FAEnabled || !policy.turnstileEnabled)
  );

  return (
    <section
      className="bg-slate-900/90 border border-slate-800 p-4 sm:p-6 rounded-2xl text-sm text-slate-200 space-y-4"
      aria-label="Política de acceso y 2FA"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/35 flex items-center justify-center text-indigo-300 shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-bold text-white text-base">Seguridad de Acceso (1 Clic)</h2>
            <p className="text-xs text-slate-400">
              Control global en servidor de 2FA y verificación anti-bot de inicio de sesión.
            </p>
          </div>
        </div>
        {savingKey && (
          <span className="inline-flex items-center gap-1.5 text-xs text-indigo-300 font-semibold">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Guardando...
          </span>
        )}
      </div>

      {loading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" /> Cargando política activa del servidor...
        </div>
      ) : policy ? (
        <div className="space-y-3">
          {hasReducedProtection && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-amber-950/50 border border-amber-500/40 text-amber-200 text-xs flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                <strong>Nivel de protección reducido.</strong> Desactivar 2FA global o la verificación anti-bot aumenta el riesgo de accesos no autorizados. El cambio quedó registrado en la bitácora de auditoría.
              </span>
            </div>
          )}

          <ToggleRow
            id="toggle-global-2fa"
            title="2FA Global (todos los usuarios)"
            description="Si lo desactivas, ningún usuario (incluyendo administradores) deberá ingresar código 2FA al iniciar sesión."
            checked={policy.global2FAEnabled}
            disabled={Boolean(savingKey)}
            warningWhenOff="Atención: tanto ingresos internacionales como administrativos entrarán solo con contraseña."
            onToggle={() => void handleToggle('global2FAEnabled')}
          />

          <ToggleRow
            id="toggle-admin-2fa-chile"
            title="Exigir 2FA a Administradores dentro de Chile"
            description="Controla si las cuentas administradoras conectadas desde Chile (ej. Santiago) deben validar código 2FA."
            checked={policy.require2FAForAdminsInChile}
            disabled={Boolean(savingKey) || !policy.global2FAEnabled}
            onToggle={() => void handleToggle('require2FAForAdminsInChile')}
          />

          <ToggleRow
            id="toggle-outside-chile-2fa"
            title="Exigir 2FA fuera de Chile"
            description="Solicita código temporal por correo cuando la conexión proviene del extranjero."
            checked={policy.require2FAOutsideChile}
            disabled={Boolean(savingKey) || !policy.global2FAEnabled}
            warningWhenOff="Las conexiones internacionales no exigirán verificación por correo."
            onToggle={() => void handleToggle('require2FAOutsideChile')}
          />

          <ToggleRow
            id="toggle-login-antibot"
            title="Verificación anti-bot en Inicio de Sesión"
            description="Activa o desactiva en 1 clic el desafío automático anti-bot del formulario de ingreso y su validación en servidor."
            checked={policy.turnstileEnabled}
            disabled={Boolean(savingKey)}
            warningWhenOff="El desafío anti-bot está omitido en el login web hasta que vuelvas a activarlo."
            onToggle={() => void handleToggle('turnstileEnabled')}
          />

          {policy.updatedAt && (
            <p className="text-[11px] text-slate-400">
              Última modificación: <strong className="text-slate-300 font-mono">{policy.updatedAt.slice(0, 19).replace('T', ' ')} UTC</strong>
              {policy.updatedBy ? <> por <strong className="text-slate-300">@{policy.updatedBy}</strong></> : null}
            </p>
          )}
        </div>
      ) : null}

      {errorMsg && (
        <div role="alert" className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && (
        <div role="status" className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
    </section>
  );
};
