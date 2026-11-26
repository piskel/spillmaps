import { useEffect, useState, type ReactNode } from 'react';

export function Section({ title, children, open = true }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="section" open={open}>
      <summary>{title}</summary>
      <div className="section-body">{children}</div>
    </details>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}

export function Slider({ label, value, min, max, step, unit = '', format, onChange }: SliderProps) {
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  const text = format ? format(value) : `${value.toFixed(decimals)}${unit ? ` ${unit}` : ''}`;
  return (
    <label className="field slider">
      <span className="field-head">
        <span>{label}</span>
        <output>{text}</output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label?: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="field">
      {label && (
        <span className="field-head">
          <span>{label}</span>
        </span>
      )}
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            role="radio"
            aria-checked={o.value === value}
            className={o.value === value ? 'on' : ''}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="field toggle">
      <span>{label}</span>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden />
    </label>
  );
}

/** Text input that commits on blur / Enter, for values that should not update on every keystroke. */
export function CommitInput({
  label,
  value,
  onCommit,
  inputMode,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
  inputMode?: 'decimal' | 'text';
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <label className="field">
      <span className="field-head">
        <span>{label}</span>
      </span>
      <input
        type="text"
        inputMode={inputMode}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== value && onCommit(draft)}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
}

export function SlotPicker({
  label,
  value,
  palette,
  onChange,
}: {
  label: string;
  value: number;
  palette: string[];
  onChange: (v: number) => void;
}) {
  const current = Math.min(value, palette.length - 1);
  return (
    <div className="field slot-row">
      <span>{label}</span>
      <div className="slots" role="radiogroup" aria-label={`${label} colour`}>
        {palette.map((c, i) => (
          <button
            key={i}
            role="radio"
            aria-checked={i === current}
            aria-label={`Colour ${i + 1}`}
            className={i === current ? 'on' : ''}
            style={{ background: c }}
            onClick={() => onChange(i)}
          />
        ))}
      </div>
    </div>
  );
}
