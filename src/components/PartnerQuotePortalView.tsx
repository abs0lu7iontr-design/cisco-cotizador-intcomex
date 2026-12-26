// ============================================================================
// CISCO AUTOMATED v2.37.0 - READ-ONLY PARTNER QUOTE PORTAL VIEW (?quote_share=)
// Portal comercial limpio y firmado criptográficamente para Partners.
// CERO exposición de costos Cisco, márgenes, internación o parámetros internos.
// ============================================================================

import React, { useEffect, useRef, useState } from 'react';
import {
  ShieldCheck,
  Printer,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  Building2,
  FileSpreadsheet,
  RefreshCw,
} from 'lucide-react';
import { CISCO_AUTOMATED_SEAL_DATA_URI } from '../core/brandingLogos';
import {
  convertQuoteLineTotal,
  convertUsdToCurrency,
  formatCurrencyAmount,
  roundQuoteAmount,
  type CurrencyCode,
} from '../core/calculations';
import type { PartnerQuoteSharePayload } from '../../functions/api/partner-quote';
import { resolveEdgeApiUrl } from '../utils/edgeCors';
import { PrivacyNoticeModal } from './PrivacyNoticeModal';

interface PartnerQuotePortalViewProps {
  token: string;
}

type ConfirmationResponse = {
  success?: boolean;
  _httpStatus?: number;
  error?: string;
  challenge?: { nonce: string; expiresAt: number; signature: string };
  confirmationReceiptId?: string;
  receiptId?: string;
  confirmedAt?: string;
  quoteContentHash?: string;
  retentionUntil?: string;
  persistedInServer?: boolean;
  quote?: PartnerQuoteSharePayload;
  access?: { viewUntil: number; proof: string };
};

async function submitPartnerConfirmation(payload: Record<string, unknown>): Promise<{ data: ConfirmationResponse | null; ok: boolean }> {
  const pyApi = (window as any).pywebview?.api;
  if (!window.location?.protocol?.startsWith('http') && typeof pyApi?.edge_partner_quote === 'function') {
    const data = await pyApi.edge_partner_quote('POST', '', JSON.stringify(payload), '');
    return { data, ok: Boolean(data?.success && (!data._httpStatus || data._httpStatus < 400)) };
  }
  const response = await fetch(resolveEdgeApiUrl('/api/partner-quote'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) return { data: await response.json().catch(() => null) as ConfirmationResponse | null, ok: false };
  const data = await response.json().catch(() => null) as ConfirmationResponse | null;
  return { data, ok: Boolean(data?.success) };
}

export const PartnerQuotePortalView: React.FC<PartnerQuotePortalViewProps> = ({ token }) => {
  const [quote, setQuote] = useState<PartnerQuoteSharePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [confirmed, setConfirmed] = useState<boolean>(false);
  const [confirmationReceipt, setConfirmationReceipt] = useState<{
    receiptId?: string;
    confirmedAt?: string;
    quoteContentHash?: string;
    persistedInServer?: boolean;
  } | null>(null);
  const [showPrivacyNotice, setShowPrivacyNotice] = useState(false);
  const [confirming, setConfirming] = useState<boolean>(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<{ nonce: string; expiresAt: number; signature: string } | null>(null);
  const [code, setCode] = useState('');
  const [verificationRequired, setVerificationRequired] = useState(false);
  const [access, setAccess] = useState<ConfirmationResponse['access']>();
  const confirmationInFlight = useRef(false);
  const isPartialQuote = Boolean(quote && (quote.truncatedFromCount ?? 0) > quote.items.length);
  const canConfirmQuote = Boolean(quote?.items.length) && !isPartialQuote;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setQuote(null);
    setAccess(undefined);
    setChallenge(null);
    setCode('');
    setVerificationRequired(false);
    setConfirmed(false);
    setConfirmationReceipt(null);
    setConfirmError(null);
    const loadPortalQuote = async () => {
      const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
      const isDesktopFile = typeof window !== 'undefined' && !window.location?.protocol?.startsWith('http');
      if (isDesktopFile && pyApi && typeof pyApi.edge_partner_quote === 'function') {
        const data: any = await pyApi.edge_partner_quote('GET', `token=${encodeURIComponent(token)}`, '', '');
        const ok = Boolean(data && (data._httpStatus ? data._httpStatus < 400 : true) && data.success);
        return { ok, data };
      }
      const res = await fetch(resolveEdgeApiUrl(`/api/partner-quote?token=${encodeURIComponent(token)}`), {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      const data: any = await res.json().catch(() => null);
      return { ok: Boolean(res.ok && data?.success), data };
    };
    loadPortalQuote()
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok || !data?.requiresVerification) {
          setError(data?.error || 'No se pudo validar el enlace de cotización.');
          return;
        }
        setVerificationRequired(true);
      })
      .catch(() => {
        if (active) setError('Error de red al consultar la cotización compartida.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const verifyRecipient = async () => {
    if (confirmationInFlight.current) return;
    confirmationInFlight.current = true;
    setConfirming(true);
    setConfirmError(null);
    try {
      const { data, ok } = await submitPartnerConfirmation({
        action: challenge ? 'verify-view' : 'send-confirmation-code', token, challenge, code,
      });
      if (!ok || !data) {
        setConfirmError(data?.error || 'No se pudo verificar el correo.');
      } else if (data.challenge) {
        setChallenge(data.challenge);
      } else if (data.quote && data.access) {
        setQuote(data.quote);
        setCurrency(data.quote.currency || 'USD');
        setAccess(data.access);
        setVerificationRequired(false);
        if (data.quote.confirmedAt) {
          setConfirmed(true);
          setConfirmationReceipt({
            receiptId: data.quote.confirmationReceiptId,
            confirmedAt: data.quote.confirmedAt,
            quoteContentHash: data.quote.quoteContentHash,
          });
        }
      }
    } catch {
      setConfirmError('Error de red al verificar el correo.');
    } finally {
      confirmationInFlight.current = false;
      setConfirming(false);
    }
  };

  const handleConfirmProposal = async () => {
    if (!quote || !canConfirmQuote || confirmationInFlight.current) return;
    confirmationInFlight.current = true;
    setConfirming(true);
    setConfirmError(null);
    try {
      if (!access || access.viewUntil <= Date.now() / 1000) {
        setQuote(null);
        setChallenge(null);
        setCode('');
        setVerificationRequired(true);
        return;
      }
      const payload = { action: 'confirm', token, access };
      const { data, ok } = await submitPartnerConfirmation(payload);
      if (!ok || !data) {
        setConfirmError(data?.error || 'No se pudo registrar la conformidad en el servidor.');
        return;
      }
      setConfirmed(true);
      setConfirmationReceipt({
        receiptId: data.confirmationReceiptId || data.receiptId,
        confirmedAt: data.confirmedAt,
        quoteContentHash: data.quoteContentHash,
        persistedInServer: data.persistedInServer !== false,
      });
    } catch {
      setConfirmError('Error de red al confirmar la propuesta. Intenta nuevamente.');
    } finally {
      confirmationInFlight.current = false;
      setConfirming(false);
    }
  };

  // Remueve ?quote_share=<token> de la barra de direcciones para evitar fuga en historial/capturas móviles
  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.location.search.includes('quote_share=')) {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('quote_share');
        window.history.replaceState({}, document.title, cleanUrl.pathname + (cleanUrl.search || '') + (cleanUrl.hash || ''));
      }
    } catch {}
  }, [token]);

  if (loading) {
    return (
      <div className="min-h-dvh bg-slate-950 text-slate-100 flex items-center justify-center p-6 pt-[env(safe-area-inset-top,1.5rem)] pb-[env(safe-area-inset-bottom,1.5rem)]">
        <div className="text-center space-y-3">
          <RefreshCw className="w-8 h-8 text-indigo-400 animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-300">Verificando firma digital de cotización...</p>
        </div>
      </div>
    );
  }

  if (verificationRequired) {
    return (
      <main className="min-h-dvh bg-slate-950 text-slate-100 grid place-items-center p-4 sm:p-6 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
        <form className="max-w-md w-full border border-slate-700 rounded-2xl bg-slate-900 p-5 sm:p-6 space-y-4"
          onSubmit={(event) => { event.preventDefault(); void verifyRecipient(); }}>
          <h1 className="text-xl font-bold">Verifica tu correo para ver la cotización</h1>
          <p className="text-sm text-slate-300">Enviaremos un código al destinatario autorizado por tu ejecutivo.</p>
          {challenge && <label className="block text-sm">Código de seis dígitos
            <input
              data-otp-input="true"
              className="block w-full min-h-[48px] mt-1 p-2.5 rounded-xl bg-slate-800 border border-slate-600 text-center text-2xl font-mono tracking-[0.3em] text-white"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              enterKeyHint="done"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </label>}
          {confirmError && <p role="alert" className="text-sm text-rose-300">{confirmError}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button className="min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2.5 font-bold disabled:opacity-50 cursor-pointer" type="submit"
              disabled={confirming || (Boolean(challenge) && code.length !== 6)}>
              {challenge ? 'Ver cotización' : 'Enviar código'}
            </button>
            {challenge && <button type="button" className="min-h-[44px] px-2 text-sm underline text-slate-300 hover:text-white cursor-pointer" disabled={confirming}
              onClick={() => { setChallenge(null); setCode(''); setConfirmError(null); }}>Solicitar otro código</button>}
          </div>
          <div className="pt-2 border-t border-slate-800 text-[11px] text-slate-400">
            Al validar tu correo aceptas el tratamiento de tus datos de verificación conforme al{' '}
            <button type="button" onClick={() => setShowPrivacyNotice(true)} className="underline text-indigo-300 cursor-pointer">
              Aviso de Privacidad y Gobernanza (Chile)
            </button>.
          </div>
        </form>
        <PrivacyNoticeModal isOpen={showPrivacyNotice} onClose={() => setShowPrivacyNotice(false)} />
      </main>
    );
  }

  if (error || !quote) {
    return (
      <div className="min-h-dvh bg-slate-950 text-slate-100 flex items-center justify-center p-6 pt-[env(safe-area-inset-top,1.5rem)] pb-[env(safe-area-inset-bottom,1.5rem)]">
        <div className="max-w-md w-full bg-slate-900 border border-rose-500/40 rounded-3xl p-6 text-center space-y-4 shadow-2xl">
          <AlertTriangle className="w-10 h-10 text-rose-400 mx-auto" />
          <h1 className="text-lg font-black text-white">Enlace de Cotización No Disponible</h1>
          <p className="text-xs text-slate-300 leading-relaxed">{error}</p>
        </div>
      </div>
    );
  }

  const rates = { USD: 1, CLP: quote.usdToClp || 981.61, UF: quote.ufToClp || 41146.83 };
  // Política Comercial Opción A: Unitario * Qty === Extendido y Suma(Extendidos) === Total Neto
  const totalDisplay = roundQuoteAmount(
    quote.items.reduce(
      (sum, item) =>
        sum +
        convertQuoteLineTotal(
          {
            precioVentaUnitario: item.unitSalePriceUsd,
            precioVentaExtendido: item.extendedSalePriceUsd,
            qty: item.qty,
          },
          currency,
          rates
        ),
      0
    ),
    currency
  );
  const expiresDateStr = new Date(quote.expiresAt * 1000).toLocaleDateString('es-CL');

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100 p-4 sm:p-8 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div className="max-w-5xl mx-auto space-y-5 sm:space-y-6">
        {/* Header */}
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 flex flex-wrap items-center justify-between gap-4 shadow-2xl">
          <div className="flex items-center space-x-3 sm:space-x-4 min-w-0">
            <img
              src={CISCO_AUTOMATED_SEAL_DATA_URI}
              alt="Intcomex Cisco"
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border border-slate-700 bg-slate-950 p-1 object-contain shrink-0"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-black text-white">Propuesta Comercial Cisco &bull; Intcomex Chile</h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700/50 inline-flex items-center gap-1 shrink-0">
                  <ShieldCheck className="w-3 h-3" /> Enlace Verificado
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1 break-words">
                Estimate <strong className="text-slate-200 font-mono">{quote.estimateId}</strong> &bull; Deal{' '}
                <strong className="text-slate-200 font-mono">{quote.dealId}</strong> &bull; Válido hasta{' '}
                <strong className="text-amber-300">{expiresDateStr}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <select
              aria-label="Moneda de visualización"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="min-h-[44px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-base sm:text-xs font-bold text-white"
            >
              <option value="USD">USD</option>
              <option value="CLP">CLP</option>
              <option value="UF">UF</option>
            </select>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex-1 sm:flex-initial min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir / PDF</span>
            </button>
          </div>
        </div>

        {/* Metadata Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
              <Building2 className="w-3.5 h-3.5 text-indigo-400" /> Partner / Canal
            </div>
            <div className="text-sm font-black text-white mt-1">{quote.partnerName}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">Cliente Final: {quote.clientName}</div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-amber-400" /> Emisión y Vigencia
            </div>
            <div className="text-sm font-black text-white mt-1">
              {new Date(quote.issuedAt).toLocaleDateString('es-CL')}
            </div>
            <div className="text-[11px] text-amber-300 mt-0.5">Vence: {expiresDateStr}</div>
          </div>
          <div className="bg-gradient-to-br from-indigo-950/90 to-emerald-950/70 border border-emerald-500/40 rounded-2xl p-4">
            <div className="text-[10px] font-bold uppercase text-emerald-300 flex items-center gap-1">
              <FileSpreadsheet className="w-3.5 h-3.5" /> Total Neto ({currency})
            </div>
            <div className="text-2xl font-black font-mono text-white mt-1">
              {formatCurrencyAmount(totalDisplay, currency)}
            </div>
            <div className="text-[11px] text-slate-300 mt-0.5">Valores netos + IVA</div>
          </div>
        </div>

        {/* Truncation Warning Banner when quote exceeds portal item cap */}
        {isPartialQuote && (
            <div className="p-3.5 rounded-2xl bg-amber-950/70 border border-amber-500/50 text-amber-200 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                <strong>Vista parcial.</strong> Este enlace muestra {quote.items.length} de {quote.truncatedFromCount} líneas y su subtotal. Solicita la propuesta completa a tu PM Intcomex antes de confirmar la OC.
              </span>
            </div>
          )}

        {/* Items Mobile Cards (< md) + Desktop Table (>= md) */}
        <div className="md:hidden space-y-3">
          {quote.items.map((item, idx) => (
            <div key={`mob-${item.partNumber}-${idx}`} className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-bold text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded">
                  #{item.lineNumber || idx + 1}
                </span>
                <span className="font-mono text-xs font-black text-indigo-300 truncate">{item.partNumber}</span>
              </div>
              <p className="text-xs text-slate-200 leading-relaxed">{item.description}</p>
              <div className="grid grid-cols-3 gap-2 p-2 rounded-xl bg-slate-950/70 border border-slate-800 text-[11px] font-mono">
                <div>
                  <span className="block text-[9px] uppercase text-slate-500">Qty</span>
                  <span className="font-bold text-white">{item.qty}</span>
                </div>
                <div>
                  <span className="block text-[9px] uppercase text-slate-500">Unit.</span>
                  <span className="text-slate-200">{formatCurrencyAmount(convertUsdToCurrency(item.unitSalePriceUsd, currency, rates), currency)}</span>
                </div>
                <div className="text-right">
                  <span className="block text-[9px] uppercase text-slate-500">Total</span>
                  <span className="font-bold text-emerald-300">
                    {formatCurrencyAmount(
                      convertQuoteLineTotal(
                        {
                          precioVentaUnitario: item.unitSalePriceUsd,
                          precioVentaExtendido: item.extendedSalePriceUsd,
                          qty: item.qty,
                        },
                        currency,
                        rates
                      ),
                      currency
                    )}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="hidden md:block bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3">Línea</th>
                  <th className="px-4 py-3">Part Number</th>
                  <th className="px-4 py-3">Descripción</th>
                  <th className="px-4 py-3 text-center">Qty</th>
                  <th className="px-4 py-3 text-right">Unitario ({currency})</th>
                  <th className="px-4 py-3 text-right">Extendido ({currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {quote.items.map((item, idx) => (
                  <tr key={`${item.partNumber}-${idx}`} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 font-mono text-slate-400">{item.lineNumber || idx + 1}</td>
                    <td className="px-4 py-2.5 font-mono font-bold text-indigo-300">{item.partNumber}</td>
                    <td className="px-4 py-2.5 text-slate-200">{item.description}</td>
                    <td className="px-4 py-2.5 text-center font-mono font-bold text-white">{item.qty}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-200">
                      {formatCurrencyAmount(convertUsdToCurrency(item.unitSalePriceUsd, currency, rates), currency)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-300">
                      {formatCurrencyAmount(
                        convertQuoteLineTotal(
                          {
                            precioVentaUnitario: item.unitSalePriceUsd,
                            precioVentaExtendido: item.extendedSalePriceUsd,
                            qty: item.qty,
                          },
                          currency,
                          rates
                        ),
                        currency
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Partner Confirmation Action */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-400">
            Preparado por <strong className="text-slate-200">{quote.preparedBy}</strong> &bull; Intcomex Chile S.A.
          </div>
          {confirmed ? (
            <div className="inline-flex flex-col sm:flex-row sm:items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 text-xs font-bold">
              <div className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {confirmationReceipt?.persistedInServer === false
                    ? `Conformidad generada localmente (sin respaldo KV en servidor). Envía tu OC con Estimate ${quote.estimateId} y este recibo.`
                    : `Conformidad registrada en servidor. Envía tu OC indicando Estimate ${quote.estimateId}.`}
                </span>
              </div>
              {confirmationReceipt?.receiptId && (
                <span className="font-mono text-[10px] text-emerald-200/90">
                  Recibo: {confirmationReceipt.receiptId}
                </span>
              )}
              {confirmationReceipt?.quoteContentHash && (
                <span className="font-mono text-[10px] text-emerald-200/80" title="Huella SHA-256 de integridad (Ley N° 19.799 FES)">
                  SHA-256: {confirmationReceipt.quoteContentHash.slice(0, 16)}…
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-end gap-1.5">
              <button
                type="button"
                disabled={confirming || !canConfirmQuote}
                onClick={handleConfirmProposal}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-black flex items-center gap-2 cursor-pointer shadow-lg shadow-emerald-600/25"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{confirming ? 'Procesando...' : 'Confirmar propuesta'}</span>
              </button>
              {confirmError && (
                <span className="text-[11px] text-rose-400 font-semibold">{confirmError}</span>
              )}
            </div>
          )}
        </div>
        <div className="text-center text-[11px] text-slate-400 pb-4">
          La confirmación por correo + OTP constituye Firma Electrónica Simple (Ley N° 19.799) con resguardo por 6 años.{' '}
          <button type="button" onClick={() => setShowPrivacyNotice(true)} className="underline text-indigo-300 hover:text-indigo-200 cursor-pointer">
            Ver Aviso de Privacidad y Gobernanza (Chile)
          </button>
        </div>
      </div>
      <PrivacyNoticeModal isOpen={showPrivacyNotice} onClose={() => setShowPrivacyNotice(false)} />
    </div>
  );
};
