import { useState } from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';

interface PercentageInputProps {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  className?: string;
  step?: number;
  min?: number;
  max?: number;
}

function roundToStep(value: number, step: number): number {
  const decimals = Math.max(0, (String(step).split('.')[1] || '').length);
  const factor = 10 ** Math.max(decimals, 1);
  return Math.round(value * factor) / factor;
}

export function PercentageInput({
  label,
  value,
  onCommit,
  className,
  step = 0.1,
  min = 0,
  max = 100,
}: PercentageInputProps) {
  const [draft, setDraft] = useState<{ text: string; original: number } | null>(null);
  const current = draft?.original === value ? draft : null;

  const parseDraftNumber = (): number | null => {
    const text = current?.text.trim().replace(',', '.');
    if (text && /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) {
      const number = Number(text);
      if (Number.isFinite(number)) return number;
    }
    return null;
  };

  const commit = () => {
    setDraft(null);
    const parsed = parseDraftNumber();
    if (parsed !== null && parsed !== value) {
      onCommit(parsed);
    }
  };

  const handleStep = (direction: 1 | -1) => {
    const base = parseDraftNumber() ?? value;
    const stepped = roundToStep(base + direction * step, step);
    const clamped = Math.max(min, Math.min(max, stepped));
    setDraft(null);
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  return (
    <div className="relative inline-flex items-center shrink-0">
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        value={current?.text ?? String(value)}
        className={`${className ?? ''} pr-5`}
        onChange={(event) => setDraft({ text: event.currentTarget.value, original: value })}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setDraft(null);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            handleStep(1);
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            handleStep(-1);
          }
        }}
      />
      <div className="absolute right-0.5 inset-y-0.5 flex flex-col justify-center">
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Aumentar ${label}`}
          title={`+${step}%`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleStep(1)}
          className="flex-1 px-1 flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800/80 rounded-tr-lg transition-colors cursor-pointer"
        >
          <ChevronUp className="w-3 h-3" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Disminuir ${label}`}
          title={`-${step}%`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleStep(-1)}
          className="flex-1 px-1 flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800/80 rounded-br-lg transition-colors cursor-pointer"
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
