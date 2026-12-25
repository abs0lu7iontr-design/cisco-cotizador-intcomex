import { useState } from 'react';
import { getFirestoreInstance } from '../modules/cloud/firebaseConfig';
import { collection as documents, doc, getDocs, setDoc, updateDoc } from '../modules/cloud/edgeFirestoreClient';
import { downloadDatabaseBackupFile, restoreEncryptedDatabaseBackup } from '../modules/cloud/databaseBackupManager';
import { getEdgeSessionHeaders, getEdgeSessionToken } from '../modules/security/edgeSessionService';
import { resolveEdgeApiUrl } from '../utils/edgeCors';

type GovernanceCase = { id: string; type: string; status: string; owner: string; dueAt: string };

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
  const [caseDueDate, setCaseDueDate] = useState('');
  const [cases, setCases] = useState<GovernanceCase[]>([]);
  const field = 'block w-full bg-slate-950 border border-slate-700 rounded p-2 text-slate-100';
  const button = 'rounded px-3 py-2 bg-indigo-700 text-white disabled:opacity-50';

  async function run(operation: () => Promise<string>) {
    if (pending) return;
    setPending(true);
    setStatus('');
    try { setStatus(await operation()); }
    catch (error) { setStatus(error instanceof Error ? error.message : 'No se pudo completar la operación.'); }
    finally { setPending(false); }
  }

  async function saveAccess() {
    const id = documentId.trim();
    if (!/^[A-Za-z0-9_.-]{1,160}$/.test(id) || id === '.' || id === '..') throw new Error('Identificador de documento inválido.');
    const { db } = getFirestoreInstance();
    if (!db) throw new Error('Conecta Cloud DB para guardar la autorización.');
    const members = [...new Set(readers.toLowerCase().split(/[\s,;]+/).filter(Boolean))];
    const ref = doc(db, collection, id);
    if (collection === 'governance_partner_contacts') await setDoc(ref, { active, emails: members });
    else if (collection === 'dsv_records' || collection === 'estimates') await updateDoc(ref, { allowedUsers: members });
    else await updateDoc(ref, { governanceOwner: owner.trim().toLowerCase(), governanceReaders: members });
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
    const record = { type: caseType, status: caseState, owner: caseOwner.trim().toLowerCase(), dueAt: caseDueDate };
    if (caseId) await updateDoc(doc(db, 'governance_cases', id), record);
    else await setDoc(doc(db, 'governance_cases', id), record);
    setCases((previous) => [{ ...record, id }, ...previous.filter((entry) => entry.id !== id)]);
    setCaseId('');
    return `Caso ${id} guardado.`;
  }

  return <section className="bg-slate-900/90 border border-slate-800 p-6 rounded-2xl text-sm text-slate-200 space-y-4" aria-label="Gobernanza de datos">
    <h2 className="font-bold text-white">Gobernanza de datos</h2>
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void run(saveAccess); }}>
      <label className="block">Colección<select className={field} value={collection} onChange={(event) => setCollection(event.target.value)}>
        <option value="governance_partner_contacts">Contactos autorizados del Portal Partner</option>
        <option value="estimates">Cotizaciones</option><option value="dsv_records">DSV</option>
        <option value="bo_order_tracking">Seguimiento BO</option><option value="cisco_pipeline_deals">Pipeline</option>
        <option value="cisco_forecast_records">Forecast</option>
      </select></label>
      <label className="block">ID de documento<input className={field} required value={documentId} onChange={(event) => setDocumentId(event.target.value)} /></label>
      {!['governance_partner_contacts', 'estimates', 'dsv_records'].includes(collection) &&
        <label className="block">Usuario responsable<input className={field} required value={owner} onChange={(event) => setOwner(event.target.value)} /></label>}
      <label className="block">{collection === 'governance_partner_contacts' ? 'Correos autorizados' : 'Usuarios lectores'} separados por comas
        <input className={field} value={readers} onChange={(event) => setReaders(event.target.value)} /></label>
      {collection === 'governance_partner_contacts' && <label className="block"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /> Permitir acceso a los contactos aprobados</label>}
      <button className={button} disabled={pending}>Reemplazar autorización</button>
    </form>
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void run(revokeLink); }}>
      <label className="block">URL del enlace Partner a revocar<input className={field} type="url" required value={link} onChange={(event) => setLink(event.target.value)} /></label>
      <button className={button} disabled={pending}>Revocar enlace</button>
    </form>
    <div className="space-y-2">
      <h3 className="font-semibold">Respaldos cifrados</h3>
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
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void run(saveCase); }}>
      <h3 className="font-semibold">Casos de privacidad e incidentes</h3>
      <label className="block">Categoría<select className={field} disabled={Boolean(caseId)} value={caseType} onChange={(event) => setCaseType(event.target.value)}>
        <option value="rights">Solicitud de derechos</option><option value="incident">Incidente</option>
      </select></label>
      <label className="block">Estado<select className={field} value={caseState} onChange={(event) => setCaseState(event.target.value)}>
        <option value="open">Abierto</option><option value="investigating">En revisión</option><option value="closed">Cerrado</option>
      </select></label>
      <label className="block">Usuario responsable<input className={field} required value={caseOwner} onChange={(event) => setCaseOwner(event.target.value)} /></label>
      <label className="block">Fecha de seguimiento<input className={field} type="date" required value={caseDueDate} onChange={(event) => setCaseDueDate(event.target.value)} /></label>
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={pending}>{caseId ? 'Actualizar caso' : 'Registrar caso'}</button>
        <button className={button} type="button" disabled={pending} onClick={() => void run(loadCases)}>Consultar casos</button>
        {caseId && <button type="button" onClick={() => setCaseId('')}>Cancelar edición</button>}
      </div>
      {cases.length > 0 && <ul className="max-h-64 overflow-auto space-y-2">{cases.map((entry) => <li key={entry.id}>
        <button type="button" className="text-left underline" onClick={() => {
          setCaseId(entry.id); setCaseType(entry.type); setCaseState(entry.status); setCaseOwner(entry.owner); setCaseDueDate(entry.dueAt);
        }}>{entry.id} · {entry.type === 'rights' ? 'Solicitud de derechos' : 'Incidente'} · {entry.dueAt}</button>
      </li>)}</ul>}
    </form>
    <p role="status" aria-live="polite">{pending ? 'Procesando…' : status}</p>
  </section>;
}
