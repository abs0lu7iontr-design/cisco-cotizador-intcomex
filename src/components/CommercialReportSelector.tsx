import { useState, type Ref } from 'react';
import { Search } from 'lucide-react';
import { getCommercialReportName } from '../modules/cloud/endCustomerReportExporter';

interface Props {
  label: string;
  allLabel: string;
  options: readonly string[];
  selected: readonly string[];
  onChange: (values: string[]) => void;
  disabled: boolean;
  searchRef?: Ref<HTMLInputElement>;
}

export function CommercialReportSelector({ label, allLabel, options, selected, onChange, disabled, searchRef }: Props) {
  const [search, setSearch] = useState('');
  const query = getCommercialReportName(search);
  const visible = options.filter((name) => getCommercialReportName(name).includes(query));
  const checked = new Set(selected);

  function toggle(name: string) {
    onChange(checked.has(name) ? selected.filter((value) => value !== name) : [...selected, name]);
  }

  return (
    <fieldset disabled={disabled} className="min-w-0 rounded-xl border border-slate-700 bg-slate-950 p-2.5 disabled:opacity-60">
      <legend className="px-1 text-[10px] font-bold uppercase text-slate-300">{label}</legend>
      <div className="flex flex-wrap items-center justify-between gap-1 pb-2">
        <button type="button" aria-pressed={!selected.length} onClick={() => onChange([])}
          className={`rounded-lg border px-2 py-1 text-[11px] font-bold ${!selected.length
            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-100' : 'border-slate-700 text-slate-200 hover:border-emerald-500'}`}>
          {allLabel}
        </button>
        <span aria-live="polite" className="text-[11px] text-slate-300">{selected.length ? `${selected.length} seleccionados` : 'Sin restricción'}</span>
      </div>
      <label className="relative block">
        <Search aria-hidden="true" className="absolute left-2.5 top-2 w-3.5 h-3.5 text-slate-400" />
        <input ref={searchRef} type="search" aria-label={`Buscar ${label.toLocaleLowerCase('es')}`} value={search}
          onChange={(event) => setSearch(event.target.value)} placeholder="Buscar en la lista"
          className="w-full rounded-lg border border-slate-700 bg-slate-900 py-1.5 pl-7 pr-2 text-white focus:border-emerald-500 focus:outline-none" />
      </label>
      <div className="mt-2 max-h-28 space-y-0.5 overflow-y-auto custom-scrollbar">
        {visible.map((name) => (
          <label key={name} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-slate-200 hover:bg-slate-800">
            <input type="checkbox" checked={checked.has(name)} onChange={() => toggle(name)} className="accent-emerald-500" />
            <span>{name}</span>
          </label>
        ))}
        {!visible.length && <p className="px-1.5 py-1 text-slate-400">Sin coincidencias.</p>}
      </div>
      {selected.length > 0 && <p className="mt-2 break-words text-[11px] text-cyan-200">{selected.join(', ')}</p>}
    </fieldset>
  );
}
