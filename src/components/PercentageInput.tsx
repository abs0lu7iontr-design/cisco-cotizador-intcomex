import { useState } from 'react';

interface PercentageInputProps {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  className?: string;
}

export function PercentageInput({ label, value, onCommit, className }: PercentageInputProps) {
  const [draft, setDraft] = useState<{ text: string; original: number } | null>(null);
  const current = draft?.original === value ? draft : null;

  const commit = () => {
    setDraft(null);
    const text = current?.text.trim().replace(',', '.');
    if (text && /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) {
      const number = Number(text);
      if (Number.isFinite(number) && number !== value) onCommit(number);
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={current?.text ?? String(value)}
      className={className}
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
        }
      }}
    />
  );
}
