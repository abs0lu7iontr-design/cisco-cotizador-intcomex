// ============================================================================
// CISCO AUTOMATED - PARTNER CREDIT SEMAPHORE & RELATED GROUPS / BRANCHES HUD
// Combines Master Intcomex XCL credit evaluation with 1-click related-entity
// switching across corporate clusters (OPCIONES, SICOT, SINATEX, SUMATEC, etc.).
// Strictly hidden when Client Presentation Mode (isClientMode) is active.
// ============================================================================

import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Building2,
  GitBranch,
  MapPin,
  Search,
  ChevronDown,
  ChevronUp,
  ArrowRightLeft,
} from 'lucide-react';
import {
  MASTER_PARTNER_DIRECTORY,
  MasterPartnerEntry,
  evaluatePartnerCreditStatus,
  formatClpCurrency,
  getRelatedGroupMembers,
  resolveMasterPartner,
} from '../core/partnerMasterCatalog';
import {
  getCachedDailyOfficialRates,
  getDefaultOfficialRatesSnapshot,
} from '../core/chileanExchangeRateService';
import { useIsClientMode } from '../core/stores/quoterActiveStore';

interface PartnerCreditAndGroupBannerProps {
  partnerName?: string | null;
  preferredXcl?: string | null;
  quoteAmountUsd: number;
  onSelectPartner?: (entry: MasterPartnerEntry) => void;
  compact?: boolean;
  allowManualLookup?: boolean;
  contextLabel?: string;
}

function readEffectiveUsdClpRate(): number {
  try {
    const snap = getCachedDailyOfficialRates(true) || getDefaultOfficialRatesSnapshot();
    return snap.dolarObservadoOficial || snap.dolarAplicadoClp || 981.61;
  } catch {
    return 981.61;
  }
}

export const PartnerCreditAndGroupBanner: React.FC<PartnerCreditAndGroupBannerProps> = ({
  partnerName,
  preferredXcl,
  quoteAmountUsd,
  onSelectPartner,
  compact = false,
  allowManualLookup = true,
  contextLabel,
}) => {
  const isClientMode = useIsClientMode();
  const [usdClpRate, setUsdClpRate] = useState<number>(() => readEffectiveUsdClpRate());
  const [isLookupOpen, setIsLookupOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    const refreshRate = () => setUsdClpRate(readEffectiveUsdClpRate());
    window.addEventListener('cisco_currency_changed', refreshRate);
    return () => window.removeEventListener('cisco_currency_changed', refreshRate);
  }, []);

  const masterPartner = useMemo(
    () => resolveMasterPartner(partnerName, preferredXcl),
    [partnerName, preferredXcl]
  );

  const evaluation = useMemo(
    () => evaluatePartnerCreditStatus(masterPartner, quoteAmountUsd, usdClpRate),
    [masterPartner, quoteAmountUsd, usdClpRate]
  );

  const groupMembers = useMemo(
    () => getRelatedGroupMembers(masterPartner),
    [masterPartner]
  );

  const filteredDirectory = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return MASTER_PARTNER_DIRECTORY;
    return MASTER_PARTNER_DIRECTORY.filter(
      (p) =>
        p.resellerName.toLowerCase().includes(q) ||
        p.xclCode.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q) ||
        (p.relatedGroupLabel || '').toLowerCase().includes(q) ||
        Boolean(p.aliases?.some((a) => a.toLowerCase().includes(q)))
    );
  }, [searchTerm]);

  // Never expose Intcomex internal credit limits, "Solo Debe", or KAM data during Client Mode
  if (isClientMode) return null;

  const palette =
    evaluation.level === 'red'
      ? {
          container: 'bg-rose-950/35 border-rose-500/45 text-rose-100',
          badge: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
          bar: 'bg-rose-500',
          icon: <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />,
          pillText: 'ALERTA CRÉDITO / PREPAGO',
        }
      : evaluation.level === 'amber'
        ? {
            container: 'bg-amber-950/30 border-amber-500/45 text-amber-100',
            badge: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
            bar: 'bg-amber-400',
            icon: <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />,
            pillText: 'REVISIÓN CREDITICIA',
          }
        : evaluation.level === 'green'
          ? {
              container: 'bg-emerald-950/25 border-emerald-500/35 text-emerald-100',
              badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
              bar: 'bg-emerald-400',
              icon: <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />,
              pillText: 'CRÉDITO HABILITADO',
            }
          : {
              container: 'bg-slate-900/75 border-slate-700/80 text-slate-200',
              badge: 'bg-slate-800 text-slate-300 border-slate-700',
              bar: 'bg-slate-500',
              icon: <Building2 className="w-4 h-4 text-slate-400 shrink-0" />,
              pillText: 'SIN COINCIDENCIA XCL',
            };

  const utilizationBarWidth =
    evaluation.utilizationPct !== null
      ? Math.min(100, Math.max(2, evaluation.utilizationPct))
      : evaluation.level === 'red'
        ? 100
        : 0;

  return (
    <div
      className={`rounded-2xl border ${palette.container} ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 sm:p-4 space-y-3'
      } transition-colors`}
    >
      {/* Top Row: Traffic light status + partner metadata + manual directory button */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className="mt-0.5">{palette.icon}</div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${palette.badge}`}
              >
                {palette.pillText}
              </span>
              {masterPartner && (
                <>
                  <span className="text-xs font-bold text-white truncate">
                    {masterPartner.resellerName}
                  </span>
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-950/80 border border-slate-700 text-cyan-300">
                    {masterPartner.xclCode}
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-slate-950/70 border border-slate-800 text-slate-300">
                    {masterPartner.crTermId || 'Sin Plazo'}
                  </span>
                  {masterPartner.city && (
                    <span className="text-[10px] inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-950/70 border border-slate-800 text-slate-300">
                      <MapPin className="w-2.5 h-2.5 text-indigo-400" />
                      {masterPartner.city}
                    </span>
                  )}
                </>
              )}
              {contextLabel && (
                <span className="text-[10px] text-slate-400 font-mono">· {contextLabel}</span>
              )}
            </div>

            <p className="text-xs font-semibold text-white">{evaluation.title}</p>
            <p className="text-[11px] text-slate-300/90 leading-snug">{evaluation.detail}</p>

            {masterPartner && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400 pt-0.5">
                <span>
                  Cupo Asignado:{' '}
                  <strong className="text-slate-200 font-mono">
                    {formatClpCurrency(masterPartner.creditLimitClp)}
                  </strong>
                </span>
                {quoteAmountUsd > 0 && (
                  <span>
                    Cotización Actual:{' '}
                    <strong className="text-cyan-300 font-mono">
                      {formatClpCurrency(evaluation.amountClp)}
                    </strong>{' '}
                    <span className="text-slate-500">
                      (US$ {quoteAmountUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} @ ${Math.round(usdClpRate)})
                    </span>
                  </span>
                )}
                <span>
                  Inside: <strong className="text-slate-200">{masterPartner.insideSales}</strong> · KAM:{' '}
                  <strong className="text-slate-200">{masterPartner.kam}</strong>
                  {masterPartner.kamId ? ` (${masterPartner.kamId})` : ''}
                </span>
              </div>
            )}

            {/* Credit utilization progress bar */}
            {masterPartner && (masterPartner.creditLimitClp || evaluation.level === 'red') && (
              <div className="w-full max-w-md h-1.5 bg-slate-950/80 rounded-full overflow-hidden border border-slate-800/80 mt-1">
                <div
                  className={`h-full ${palette.bar} transition-all duration-300`}
                  style={{ width: `${utilizationBarWidth}%` }}
                />
              </div>
            )}
          </div>
        </div>

        {allowManualLookup && onSelectPartner && (
          <button
            type="button"
            onClick={() => setIsLookupOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-950/85 hover:bg-slate-900 border border-slate-700/80 text-[11px] font-semibold text-slate-200 transition-colors cursor-pointer shrink-0"
            title={`Buscar Partner o Sucursal en el Maestro Oficial Intcomex (${MASTER_PARTNER_DIRECTORY.length} registros)`}
          >
            <ArrowRightLeft className="w-3.5 h-3.5 text-cyan-400" />
            <span>{masterPartner ? 'Cambiar Partner / XCL' : 'Asignar Partner XCL'}</span>
            {isLookupOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        )}
      </div>

      {/* Related Corporate Group / Branches Switcher (Idea 2) */}
      {groupMembers.length > 1 && (
        <div className="pt-2 border-t border-slate-800/60 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-bold text-indigo-300 flex items-center gap-1.5">
              <GitBranch className="w-3.5 h-3.5 text-indigo-400" />
              <span>
                {masterPartner?.relatedGroupLabel || 'Sociedades y Sucursales Relacionadas'} ({groupMembers.length} entidades)
              </span>
            </span>
            {evaluation.hasRelatedAlternatives && (
              <span className="text-[10px] font-semibold text-emerald-300 bg-emerald-950/70 border border-emerald-700/50 px-2 py-0.5 rounded-full">
                Alternativa con cupo disponible en grupo: {evaluation.alternativeMembers[0].branchLabel || evaluation.alternativeMembers[0].resellerName}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {groupMembers.map((member) => {
              const isCurrent = masterPartner?.xclCode === member.xclCode;
              const memberRisk =
                member.creditFlag === 'SOLO_DEBE' || member.creditFlag === 'CASH_ONLY'
                  ? 'border-rose-500/40 text-rose-200'
                  : member.creditFlag === 'UNPROVISIONED' || member.creditFlag === 'PREPAY_RESTRICTED'
                    ? 'border-amber-500/40 text-amber-200'
                    : 'border-slate-700 text-slate-200';
              return (
                <button
                  key={member.xclCode}
                  type="button"
                  disabled={!onSelectPartner || isCurrent}
                  onClick={() => onSelectPartner?.(member)}
                  className={`px-2.5 py-1.5 rounded-xl border text-left transition-all text-[10px] leading-tight ${
                    isCurrent
                      ? 'bg-indigo-600/30 border-indigo-400 text-white ring-1 ring-indigo-400/50 cursor-default'
                      : `bg-slate-950/80 hover:bg-slate-900 ${memberRisk} ${
                          onSelectPartner ? 'cursor-pointer' : 'cursor-default'
                        }`
                  }`}
                  title={`${member.resellerName} (${member.xclCode}) · ${member.city} · ${member.crTermId || 'N/D'} · ${formatClpCurrency(member.creditLimitClp)}`}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    <span>{member.branchLabel || member.resellerName}</span>
                    <span className="font-mono text-[9px] text-cyan-300">{member.xclCode}</span>
                  </div>
                  <div className="text-[9px] text-slate-400 font-mono mt-0.5">
                    {member.city} · {member.crTermId || 'Sin Plazo'} · {formatClpCurrency(member.creditLimitClp)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Searchable Master Partner Dropdown */}
      {isLookupOpen && onSelectPartner && (
        <div className="pt-2 border-t border-slate-800/70 space-y-2 animate-fade-in">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por nombre, alias (SINATEX, OPCIONES, SICOT), XCL o ciudad..."
              className="w-full bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none"
            />
          </div>
          <div className="max-h-48 overflow-y-auto custom-scrollbar divide-y divide-slate-800/60 rounded-xl border border-slate-800 bg-slate-950/90">
            {filteredDirectory.slice(0, 30).map((entry) => {
              const isSelected = masterPartner?.xclCode === entry.xclCode;
              return (
                <button
                  key={entry.xclCode}
                  type="button"
                  onClick={() => {
                    onSelectPartner(entry);
                    setIsLookupOpen(false);
                    setSearchTerm('');
                  }}
                  className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-[11px] hover:bg-slate-900 transition-colors cursor-pointer ${
                    isSelected ? 'bg-indigo-950/50 text-white' : 'text-slate-200'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold truncate flex items-center gap-1.5">
                      <span>{entry.resellerName}</span>
                      {entry.relatedGroupLabel && (
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-indigo-950/80 text-indigo-300 border border-indigo-700/50">
                          {entry.relatedGroupLabel}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono">
                      {entry.xclCode} · {entry.city} · Inside: {entry.insideSales} · KAM: {entry.kam}
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono">
                    <div
                      className={`text-[10px] font-bold ${
                        entry.creditFlag === 'SOLO_DEBE' || entry.creditFlag === 'CASH_ONLY'
                          ? 'text-rose-400'
                          : entry.creditFlag === 'UNPROVISIONED' || entry.creditFlag === 'PREPAY_RESTRICTED'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {entry.crTermId || 'N/D'}
                    </div>
                    <div className="text-[10px] text-slate-300">
                      {formatClpCurrency(entry.creditLimitClp)}
                    </div>
                  </div>
                </button>
              );
            })}
            {filteredDirectory.length === 0 && (
              <div className="p-3 text-center text-[11px] text-slate-500">
                No se encontraron partners con "{searchTerm}".
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
