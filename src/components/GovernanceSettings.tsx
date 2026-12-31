import { useState } from 'react';
import { getFirestoreInstance } from '../modules/cloud/firebaseConfig';
import {
  collection as documents,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  recordCommercialFileEvent,
} from '../modules/cloud/edgeFirestoreClient';
import { downloadDatabaseBackupFile, restoreEncryptedDatabaseBackup } from '../modules/cloud/databaseBackupManager';
import { getEdgeSessionHeaders, getEdgeSessionToken } from '../modules/security/edgeSessionService';
import { resolveEdgeApiUrl } from '../utils/edgeCors';
import {
  CHILE_DATA_CLASSIFICATION_MATRIX,
  DESKTOP_CUSTODY_CHECKLIST,
  computeAnciDeadlines,
  computeArcopDueDate,
} from '../core/governance/chileCompliance';
import { PrivacyNoticeModal } from './PrivacyNoticeModal';

type GovernanceCase = {
  id: string;
  type: string;
  status: string;
  owner: string;
  dueAt: string;
  extended?: boolean;
  summary?: string;
  detectedAt?: string;
  earlyWarningAt?: string;
  technicalUpdateAt?: string;
  finalReportAt?: string;
};

type AuditEventRow = {
  id: string;
  actor: string;
  action: string;
  resource: string;
  result: string;
  severity?: string;
  category?: string;
  detail?: string;
  occurredAt: string;
};

function downloadJsonFile(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatNowForDatetimeInput(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function GovernanceSettings() {
  const [documentId, setDocumentId] = useState('');
  const [collection, setCollection] = useState('governance_partner_contacts');
  const [owner, setOwner] = useState('');
  const [readers, setReaders] = useState('');
  const [active, setActive] = useState(true);
  const [link, setLink] = useState('');
  const [phrase, setPhrase] = useState('');
  const [file, setFile] = useState<File>();
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [caseId, setCaseId] = useState('');
  const [caseType, setCaseType] = useState('rights');
  const [caseState, setCaseState] = useState('open');
  const [caseOwner, setCaseOwner] = useState('');
  const [caseDueDate, setCaseDueDate] = useState(() => computeArcopDueDate());
  const [caseDetectedAt, setCaseDetectedAt] = useState(() => formatNowForDatetimeInput());
  const [caseExtended, setCaseExtended] = useState(false);
  const [caseSummary, setCaseSummary] = useState('');
  const [cases, setCases] = useState<GovernanceCase[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEventRow[]>([]);
  const [subjectQuery, setSubjectQuery] = useState('');
  const [showPrivacyNotice, setShowPrivacyNotice] = useState(false);
  const [showMatrix, setShowMatrix] = useState(false);

  const field = 'block w-full min-h-[44px] bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-base sm:text-sm text-slate-100';
  const button = 'min-h-[44px] rounded-lg px-3.5 py-2 bg-indigo-700 hover:bg-indigo-600 text-white font-semibold disabled:opacity-50 cursor-pointer';
  const secondaryBtn = 'min-h-[44px] rounded-lg px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 disabled:opacity-50 cursor-pointer';

  async function run(operation: () => Promise<string>) {
    if (pending) return;
    setPending(true);
    setStatus('');
    try { setStatus(await operation()); }
    catch (error) { setStatus(error instanceof Error ? error.message : 'No se pudo completar la operación.'); }
    finally { setPending(false); }
  }

  function resetCaseForm() {
    setCaseId('');
    setCaseType('rights');
    setCaseState('open');
    setCaseOwner('');
    setCaseDueDate(computeArcopDueDate());
    setCaseDetectedAt(formatNowForDatetimeInput());
    setCaseExtended(false);
    setCaseSummary('');
  }

  async function saveAccess() {
    const id = documentId.trim();
    if (!/^[A-Za-z0-9_.-]{1,160}$/.test(id) || id === '.' || id === '..') throw new Error('Identificador de documento inválido.');
    const { db } = getFirestoreInstance();
    if (!db) throw new Error('Conecta Cloud DB para guardar la autorización.');
    const members = [...new Set(readers.toLowerCase().split(/[\s,;]+/).filter(Boolean))];
    const needsOwner = !['governance_partner_contacts', 'estimates', 'dsv_records'].includes(collection);
    const cleanOwner = owner.trim().toLowerCase();
    if (needsOwner && !cleanOwner) {
      throw new Error('Debes indicar un usuario responsable válido.');
    }
    if (collection !== 'governance_partner_contacts' && (members.length > 0 || (needsOwner && Boolean(cleanOwner)))) {
      // Validación contra usuarios activos registrados en la plataforma (evita permisos huérfanos)
      const usersSnap = await getDocs(documents(db, 'users'));
      const activeUsers = new Set(
        usersSnap.docs
          .filter((entry) => {
            const rawActive = (entry.data() as Record<string, unknown>).is_active;
            return rawActive !== 0 && rawActive !== false && rawActive !== '0';
          })
          .map((entry) => String((entry.data() as Record<string, unknown>).username || entry.id).trim().toLowerCase())
      );
      if (activeUsers.size > 0) {
        const invalid = members.filter((m) => !activeUsers.has(m));
        if (invalid.length > 0) {
          throw new Error(`Usuarios inactivos o inexistentes: ${invalid.join(', ')}. Verifica antes de asignar.`);
        }
        if (needsOwner && cleanOwner && !activeUsers.has(cleanOwner)) {
          throw new Error(`El usuario responsable "${owner.trim()}" no está activo en la plataforma.`);
        }
      }
    }
    const ref = doc(db, collection, id);
    if (collection === 'governance_partner_contacts') await setDoc(ref, { active, emails: members });
    else if (collection === 'dsv_records' || collection === 'estimates') await updateDoc(ref, { allowedUsers: members });
    else await updateDoc(ref, { governanceOwner: cleanOwner, governanceReaders: members });
    return 'Autorización guardada. La lista ingresada sustituye la anterior.';
  }

  async function revokeLink() {
    const token = new URL(link).searchParams.get('quote_share');
    if (!token) throw new Error('Ingresa la URL completa del Portal Partner.');
    const payload = JSON.stringify({ action: 'revoke', token });
    const bridge = (window as any).pywebview?.api;
    const result = !window.location.protocol.startsWith('http') && typeof bridge?.edge_partner_quote === 'function'
      ? await bridge.edge_partner_quote('POST', '', payload, getEdgeSessionToken() || '')
      : await fetch(resolveEdgeApiUrl('/api/partner-quote'), { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...getEdgeSessionHeaders() }, body: payload }).then((response) => response.json());
    if (!result?.success) throw new Error(result?.error || 'No se pudo revocar el enlace.');
    setLink('');
    return 'Enlace revocado.';
  }

  async function loadCases() {
    const { db } = getFirestoreInstance();
    if (!db) throw new Error('Conecta Cloud DB para consultar casos.');
    const snapshot = await getDocs(documents(db, 'governance_cases'));
    setCases(snapshot.docs.map((entry) => ({ ...(entry.data() as Omit<GovernanceCase, 'id'>), id: entry.id }))
      .sort((left, right) => left.dueAt.localeCompare(right.dueAt)));
    return 'Registro de casos actualizado.';
  }

  async function saveCase() {
    const { db } = getFirestoreInstance();
    if (!db) throw new Error('Conecta Cloud DB para registrar el caso.');
    const id = caseId || crypto.randomUUID();
    const existingCase = caseId ? cases.find((entry) => entry.id === caseId) : undefined;
    const detectedIso = caseDetectedAt && Number.isFinite(Date.parse(caseDetectedAt))
      ? new Date(Date.parse(caseDetectedAt)).toISOString()
      : existingCase?.detectedAt || new Date().toISOString();
    const shouldRecomputeAnci =
      caseType === 'incident' &&
      (!existingCase ||
        !existingCase.detectedAt ||
        !existingCase.earlyWarningAt ||
        !existingCase.technicalUpdateAt ||
        !existingCase.finalReportAt ||
        (Boolean(caseDetectedAt) && existingCase.detectedAt.slice(0, 16) !== detectedIso.slice(0, 16)));
    const computedAnci = caseType === 'incident' ? computeAnciDeadlines(detectedIso) : null;
    const resolvedAnci =
      caseType === 'incident'
        ? shouldRecomputeAnci
          ? computedAnci!
          : {
              detectedAt: existingCase?.detectedAt || computedAnci!.detectedAt,
              earlyWarningAt: existingCase?.earlyWarningAt || computedAnci!.earlyWarningAt,
              technicalUpdateAt: existingCase?.technicalUpdateAt || computedAnci!.technicalUpdateAt,
              finalReportAt: existingCase?.finalReportAt || computedAnci!.finalReportAt,
            }
        : null;
    const cleanSummary = caseSummary.trim().slice(0, 300);
    const record: Record<string, unknown> = {
      type: caseType,
      status: caseState,
      owner: caseOwner.trim().toLowerCase(),
      dueAt: caseDueDate,
      summary: cleanSummary,
      ...(caseType === 'rights' ? { extended: caseExtended } : {}),
      ...(resolvedAnci
        ? {
            detectedAt: resolvedAnci.detectedAt,
            earlyWarningAt: resolvedAnci.earlyWarningAt,
            technicalUpdateAt: resolvedAnci.technicalUpdateAt,
            finalReportAt: resolvedAnci.finalReportAt,
          }
        : {}),
    };
    if (caseId) await updateDoc(doc(db, 'governance_cases', id), record);
    else await setDoc(doc(db, 'governance_cases', id), record);
    const savedDueDate = caseDueDate;
    const savedType = caseType;
    setCases((previous) =>
      [
        { ...existingCase, id, ...(record as Omit<GovernanceCase, 'id'>) },
        ...previous.filter((entry) => entry.id !== id),
      ].sort((left, right) => String(left.dueAt || '').localeCompare(String(right.dueAt || '')))
    );
    resetCaseForm();
    return resolvedAnci && shouldRecomputeAnci
      ? `Incidente ${id} guardado. Plazos ANCI (Ley N° 21.663): 3h ${resolvedAnci.earlyWarningAt.slice(0, 16).replace('T', ' ')}Z · 72h ${resolvedAnci.technicalUpdateAt.slice(0, 10)} · 15d ${resolvedAnci.finalReportAt.slice(0, 10)}.`
      : savedType === 'incident'
        ? `Incidente ${id} actualizado conservando los plazos ANCI originales.`
        : `Caso ARCOP+ ${id} guardado (SLA ${savedDueDate}).`;
  }

  async function loadAuditEvents() {
    const { db } = getFirestoreInstance();
    if (!db) throw new Error('Conecta Cloud DB para consultar la bitácora.');
    const snapshot = await getDocs(documents(db, 'governance_audit_events'));
    const rows = snapshot.docs
      .map((entry) => ({ id: entry.id, ...(entry.data() as Omit<AuditEventRow, 'id'>) }))
      .sort((a, b) => String(b.occurredAt || '').localeCompare(String(a.occurredAt || '')))
      .slice(0, 100);
    setAuditEvents(rows);
    return `Bitácora cargada (${rows.length} eventos más recientes, solo lectura inmutable).`;
  }

  async function exportArcopSubjectBundle() {
    const query = subjectQuery.trim().toLowerCase();
    if (!query || query.length < 3) throw new Error('Ingresa un correo o usuario válido (mín. 3 caracteres).');
    const { db } = getFirestoreInstance();
    if (!db) throw new Error('Conecta Cloud DB para generar el paquete ARCOP+.');
    const collections = [
      'users',
      'estimates',
      'dsv_records',
      'bo_order_tracking',
      'cisco_forecast_records',
      'cisco_pipeline_deals',
      'deal_reminders',
      'app_feedback_tickets',
      'governance_cases',
    ] as const;
    const matchesSubject = (id: string, data: Record<string, unknown>): boolean => {
      if (id.toLowerCase() === query) return true;
      const scalarValues = [
        data.username,
        data.email,
        data.ownerUsername,
        data.creatorUsername,
        data.createdBy,
        data.userId,
        data.uid,
        data.governanceOwner,
        data.reporter,
        data.owner,
        (data.creator as Record<string, unknown> | undefined)?.username,
        (data.creator as Record<string, unknown> | undefined)?.email,
        (data.author as Record<string, unknown> | undefined)?.username,
        (data.author as Record<string, unknown> | undefined)?.email,
      ];
      const matchesInArray = (arr: unknown): boolean =>
        Array.isArray(arr) &&
        arr.some((entry) => {
          if (typeof entry === 'string') return entry.trim().toLowerCase() === query;
          if (entry && typeof entry === 'object') {
            const obj = entry as Record<string, unknown>;
            const author = obj.author as Record<string, unknown> | undefined;
            return (
              (typeof obj.username === 'string' && obj.username.trim().toLowerCase() === query) ||
              (typeof obj.email === 'string' && obj.email.trim().toLowerCase() === query) ||
              (typeof author?.username === 'string' && author.username.trim().toLowerCase() === query) ||
              (typeof author?.email === 'string' && author.email.trim().toLowerCase() === query)
            );
          }
          return false;
        });
      return (
        scalarValues.some((val) => typeof val === 'string' && val.trim().toLowerCase() === query) ||
        matchesInArray(data.allowedUsers) ||
        matchesInArray(data.governanceReaders) ||
        matchesInArray(data.responses)
      );
    };
    const matches: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = {};
    let total = 0;
    for (const col of collections) {
      const snap = await getDocs(documents(db, col));
      const matched = snap.docs
        .map((entry) => ({ id: entry.id, data: entry.data() as Record<string, unknown> }))
        .filter(({ id, data }) => matchesSubject(id, data))
        .map(({ id, data }) => {
          const safe = { ...data };
          delete safe.password_hash;
          delete safe.passwordHash;
          delete safe.password;
          delete safe.salt;
          delete safe.sessionEpoch;
          return { id, data: safe };
        });
      matches[col] = matched;
      total += matched.length;
    }
    downloadJsonFile(`ARCOP_Export_${query.replace(/[^a-z0-9._-]/g, '_')}_${new Date().toISOString().slice(0, 10)}.json`, {
      generatedAt: new Date().toISOString(),
      legalBasis: 'Ley N° 19.628 / Ley N° 21.719 (Acceso y Portabilidad ARCOP+)',
      subjectQuery: query,
      totalRecords: total,
      matches,
    });
    await recordCommercialFileEvent('arcop-export' as Parameters<typeof recordCommercialFileEvent>[0], total);
    return `Paquete ARCOP+ exportado (${total} registros coincidentes, sin hashes de contraseñas).`;
  }

  const detectedIsoPreview = caseDetectedAt && Number.isFinite(Date.parse(caseDetectedAt))
    ? new Date(Date.parse(caseDetectedAt)).toISOString()
    : undefined;
  const anciPreview = caseType === 'incident' ? computeAnciDeadlines(detectedIsoPreview) : null;

  return <section className="bg-slate-900/90 border border-slate-800 p-4 sm:p-6 rounded-2xl text-sm text-slate-200 space-y-5" aria-label="Gobernanza de datos">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="font-bold text-white text-base">Gobernanza de datos (Chile)</h2>
        <p className="text-xs text-slate-400">
          Ley N° 19.628 · Ley N° 21.719 (oct. 2027 vía Ley N° 21.855) · Ley N° 21.663 (ANCI) · Ley N° 21.595 / 21.459 · Ley N° 19.799 · Código Tributario (6 años)
        </p>
      </div>
      <div className="flex gap-2">
        <button type="button" className={secondaryBtn} onClick={() => setShowMatrix((v) => !v)}>
          {showMatrix ? 'Ocultar matriz' : 'Matriz y checklist'}
        </button>
        <button type="button" className={secondaryBtn} onClick={() => setShowPrivacyNotice(true)}>
          Aviso de Privacidad
        </button>
      </div>
    </div>

    {showMatrix && (
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3 text-xs">
        <h3 className="font-bold text-indigo-300 uppercase tracking-wider text-[11px]">Matriz de Clasificación y Retención</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead className="text-slate-400 border-b border-slate-800">
              <tr><th className="py-1.5 pr-3">Flujo</th><th className="py-1.5 pr-3">Base jurídica</th><th className="py-1.5">Retención</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {CHILE_DATA_CLASSIFICATION_MATRIX.map((row) => (
                <tr key={row.flow}>
                  <td className="py-1.5 pr-3 font-semibold text-white">{row.flow}</td>
                  <td className="py-1.5 pr-3 text-slate-300">{row.legalBasis}</td>
                  <td className="py-1.5 text-slate-400">{row.retentionLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="pt-2 border-t border-slate-800">
          <h4 className="font-bold text-amber-300 text-[11px] uppercase mb-1">Checklist de Custodia Desktop y Proveedores (TI/Legal)</h4>
          <ul className="list-disc pl-5 space-y-1 text-slate-300">
            {DESKTOP_CUSTODY_CHECKLIST.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
      </div>
    )}

    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void run(saveAccess); }}>
      <h3 className="font-semibold text-white">Autorizaciones de cartera y contactos aprobados</h3>
      <label className="block">Colección<select className={field} value={collection} onChange={(event) => setCollection(event.target.value)}>
        <option value="governance_partner_contacts">Contactos autorizados del Portal Partner</option>
        <option value="estimates">Cotizaciones</option><option value="dsv_records">DSV</option>
        <option value="bo_order_tracking">Seguimiento BO</option><option value="cisco_pipeline_deals">Pipeline</option>
        <option value="cisco_forecast_records">Forecast</option>
      </select></label>
      <label className="block">ID de documento<input className={field} required value={documentId} onChange={(event) => setDocumentId(event.target.value)} /></label>
      {!['governance_partner_contacts', 'estimates', 'dsv_records'].includes(collection) &&
        <label className="block">Usuario responsable<input className={field} required value={owner} onChange={(event) => setOwner(event.target.value)} /></label>}
      <label className="block">{collection === 'governance_partner_contacts' ? 'Correos autorizados' : 'Usuarios lectores activos'} separados por comas
        <input className={field} value={readers} onChange={(event) => setReaders(event.target.value)} /></label>
      {collection === 'governance_partner_contacts' && <label className="block"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /> Permitir acceso a los contactos aprobados</label>}
      <button className={button} disabled={pending}>Reemplazar autorización</button>
    </form>

    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void run(revokeLink); }}>
      <label className="block">URL del enlace Partner a revocar<input className={field} type="url" required value={link} onChange={(event) => setLink(event.target.value)} /></label>
      <button className={button} disabled={pending}>Revocar enlace</button>
    </form>

    <div className="space-y-2">
      <h3 className="font-semibold text-white">Respaldos cifrados (AES-256-GCM / PBKDF2 600k)</h3>
      <label className="block">Frase de respaldo de al menos 16 caracteres<input className={field} type="password" autoComplete="new-password" value={phrase} onChange={(event) => setPhrase(event.target.value)} /></label>
      <label className="block">Archivo a restaurar<input className={field} type="file" accept=".json" onChange={(event) => setFile(event.target.files?.[0])} /></label>
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={pending || phrase.length < 16} onClick={() => void run(async () => {
          try { await downloadDatabaseBackupFile(phrase); return 'Descarga del respaldo cifrado iniciada.'; }
          finally { setPhrase(''); }
        })}>Exportar respaldo</button>
        <button className={button} disabled={pending || !file || phrase.length < 16} onClick={() => void run(async () => {
          if (!file) throw new Error('Selecciona un respaldo.');
          if (file.size > 141 * 1024 * 1024) throw new Error('El respaldo excede el tamaño admitido.');
          try { return (await restoreEncryptedDatabaseBackup(await file.text(), phrase)).message; }
          finally { setPhrase(''); }
        })}>Restaurar en este equipo</button>
      </div>
    </div>

    <div className="space-y-2 border-t border-slate-800 pt-4">
      <h3 className="font-semibold text-white">Portabilidad / Acceso ARCOP+ (Exportar datos por titular)</h3>
      <div className="flex flex-wrap gap-2">
        <input
          className={`${field} flex-1 min-w-[220px]`}
          placeholder="Correo o usuario del titular (ej. mskill o contacto@cliente.cl)"
          value={subjectQuery}
          onChange={(e) => setSubjectQuery(e.target.value)}
        />
        <button type="button" className={button} disabled={pending || subjectQuery.trim().length < 3} onClick={() => void run(exportArcopSubjectBundle)}>
          Exportar paquete JSON
        </button>
      </div>
    </div>

    <form className="space-y-2 border-t border-slate-800 pt-4" onSubmit={(event) => { event.preventDefault(); void run(saveCase); }}>
      <h3 className="font-semibold text-white">Casos ARCOP+ e Incidentes ANCI (Ley N° 21.663)</h3>
      <label className="block">Categoría<select className={field} disabled={Boolean(caseId)} value={caseType} onChange={(event) => {
        const nextType = event.target.value;
        setCaseType(nextType);
        if (nextType === 'incident') {
          const nowStr = formatNowForDatetimeInput();
          setCaseDetectedAt(nowStr);
          setCaseDueDate(computeAnciDeadlines(new Date(Date.parse(nowStr)).toISOString()).finalReportAt.slice(0, 10));
        } else {
          setCaseDueDate(computeArcopDueDate(undefined, caseExtended));
        }
      }}>
        <option value="rights">Solicitud de derechos (ARCOP+ — SLA 30d corridos)</option>
        <option value="incident">Incidente de ciberseguridad (ANCI — 3h / 72h / 15d)</option>
      </select></label>
      {caseType === 'rights' && (
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={caseExtended}
            onChange={(e) => {
              setCaseExtended(e.target.checked);
              setCaseDueDate(computeArcopDueDate(undefined, e.target.checked));
            }}
          />
          Aplicar prórroga legal fundada (+30 días adicionales, Art. 11 Ley N° 21.719)
        </label>
      )}
      {caseType === 'incident' && (
        <label className="block">Fecha/hora real de detección del incidente (ANCI)
          <input
            className={field}
            type="datetime-local"
            value={caseDetectedAt}
            onChange={(e) => {
              setCaseDetectedAt(e.target.value);
              const ms = Date.parse(e.target.value);
              if (Number.isFinite(ms)) {
                setCaseDueDate(computeAnciDeadlines(new Date(ms).toISOString()).finalReportAt.slice(0, 10));
              }
            }}
          />
        </label>
      )}
      {anciPreview && (
        <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-600/40 text-[11px] text-amber-200 space-y-1">
          <div className="font-bold">Plazos ANCI automáticos según detección (Ley N° 21.663):</div>
          <div>• Alerta temprana (máx. 3 h): <strong className="font-mono">{anciPreview.earlyWarningAt.slice(0, 16).replace('T', ' ')} UTC</strong></div>
          <div>• Reporte técnico (máx. 72 h): <strong className="font-mono">{anciPreview.technicalUpdateAt.slice(0, 16).replace('T', ' ')} UTC</strong></div>
          <div>• Informe final (máx. 15 días): <strong className="font-mono">{anciPreview.finalReportAt.slice(0, 10)}</strong></div>
        </div>
      )}
      <label className="block">Estado<select className={field} value={caseState} onChange={(event) => setCaseState(event.target.value)}>
        <option value="open">Abierto</option><option value="investigating">En revisión</option><option value="closed">Cerrado</option>
      </select></label>
      <label className="block">Usuario responsable<input className={field} required value={caseOwner} onChange={(event) => setCaseOwner(event.target.value)} /></label>
      <label className="block">Fecha límite / seguimiento<input className={field} type="date" required value={caseDueDate} onChange={(event) => setCaseDueDate(event.target.value)} /></label>
      <label className="block">Resumen breve (sin datos sensibles)<input className={field} maxLength={300} value={caseSummary} onChange={(event) => setCaseSummary(event.target.value)} /></label>
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={pending}>{caseId ? 'Actualizar caso' : 'Registrar caso'}</button>
        <button className={secondaryBtn} type="button" disabled={pending} onClick={() => void run(loadCases)}>Consultar casos</button>
        {caseId && <button type="button" className={secondaryBtn} onClick={resetCaseForm}>Cancelar edición</button>}
      </div>
      {cases.length > 0 && <ul className="max-h-64 overflow-auto space-y-2">{cases.map((entry) => <li key={entry.id}>
        <button type="button" className="text-left underline" onClick={() => {
          setCaseId(entry.id);
          setCaseType(entry.type);
          setCaseState(entry.status);
          setCaseOwner(entry.owner);
          setCaseDueDate(entry.dueAt);
          setCaseExtended(Boolean(entry.extended));
          setCaseSummary(entry.summary || '');
          if (entry.detectedAt && Number.isFinite(Date.parse(entry.detectedAt))) {
            setCaseDetectedAt(formatNowForDatetimeInput(new Date(entry.detectedAt)));
          } else {
            setCaseDetectedAt(formatNowForDatetimeInput());
          }
        }}>
          {entry.id} · {entry.type === 'rights' ? 'ARCOP+' : 'Incidente ANCI'} · {entry.status} · Vence {entry.dueAt}
          {entry.type === 'incident' && entry.earlyWarningAt ? ` · 3h ${entry.earlyWarningAt.slice(0, 16).replace('T', ' ')}Z` : ''}
        </button>
      </li>)}</ul>}
    </form>

    <div className="space-y-2 border-t border-slate-800 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-white">Bitácora inmutable de auditoría MPD (Ley N° 21.595)</h3>
        <div className="flex gap-2">
          <button type="button" className={secondaryBtn} disabled={pending} onClick={() => void run(loadAuditEvents)}>
            Cargar últimos 100 eventos
          </button>
          {auditEvents.length > 0 && (
            <button type="button" className={button} onClick={() => downloadJsonFile(`Auditoria_Gobernanza_${new Date().toISOString().slice(0, 10)}.json`, auditEvents)}>
              Exportar JSON
            </button>
          )}
        </div>
      </div>
      {auditEvents.length > 0 && (
        <div className="overflow-x-auto max-h-64 rounded-xl border border-slate-800">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 sticky top-0">
              <tr><th className="px-2 py-1.5">Fecha</th><th className="px-2 py-1.5">Actor</th><th className="px-2 py-1.5">Acción</th><th className="px-2 py-1.5">Recurso</th><th className="px-2 py-1.5">Resultado</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {auditEvents.map((ev) => (
                <tr key={ev.id}>
                  <td className="px-2 py-1 font-mono text-slate-400 whitespace-nowrap">{String(ev.occurredAt || '').slice(0, 19).replace('T', ' ')}</td>
                  <td className="px-2 py-1 text-white">{ev.actor}</td>
                  <td className="px-2 py-1 text-indigo-300 font-mono">{ev.action}</td>
                  <td className="px-2 py-1 text-slate-300 truncate max-w-[200px]">{ev.resource}</td>
                  <td className={`px-2 py-1 font-bold ${ev.result === 'denied' ? 'text-rose-400' : 'text-emerald-400'}`}>{ev.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>

    <p role="status" aria-live="polite" className="text-xs text-cyan-300 font-semibold">{pending ? 'Procesando…' : status}</p>
    <PrivacyNoticeModal isOpen={showPrivacyNotice} onClose={() => setShowPrivacyNotice(false)} />
  </section>;
}
