import { useId, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';

const LABEL = 'text-xs text-soft';

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-line px-4 py-4">
      <header className="mb-3 flex h-5 items-center justify-between">
        <h2 className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-muted">{title}</h2>
        {aside}
      </header>
      <div className="space-y-3.5">{children}</div>
    </section>
  );
}

export function Button({
  variant = 'outline',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'solid' | 'outline' }) {
  const look =
    variant === 'solid'
      ? 'bg-accent text-accent-ink hover:bg-accent-hi'
      : 'border border-line text-soft hover:border-muted hover:text-ink';
  return (
    <button
      type="button"
      className={`inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-[3px] px-2.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors disabled:pointer-events-none disabled:opacity-35 ${look} ${className}`}
      {...props}
    />
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format = String,
  disabled = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
  disabled?: boolean;
}) {
  const id = useId();
  const fill = ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100;
  return (
    <div className={disabled ? 'opacity-40' : undefined}>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className={LABEL}>
          {label}
        </label>
        <output htmlFor={id} className="text-xs tabular-nums text-ink">
          {format(value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        className="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        style={{ '--fill': `${fill}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

export function Segmented<T extends string | number>({
  label,
  hideLabel = false,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  hideLabel?: boolean;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className={disabled ? 'opacity-40' : undefined}>
      {!hideLabel && <div className={`mb-1.5 ${LABEL}`}>{label}</div>}
      <div role="radiogroup" aria-label={label} className="flex rounded-[3px] border border-line p-0.5">
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => onChange(option.value)}
              className={`h-6 min-w-0 flex-1 rounded-[2px] px-1 text-[11px] font-bold uppercase tracking-[0.06em] transition-colors ${
                active ? 'bg-ink text-night' : 'text-muted hover:text-ink'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group flex w-full items-center justify-between gap-3 text-left disabled:opacity-40"
    >
      <span className={LABEL}>{label}</span>
      <span
        aria-hidden
        className={`relative h-4 w-7 shrink-0 rounded-[3px] border transition-colors ${
          checked ? 'border-accent bg-accent' : 'border-line bg-transparent group-hover:border-muted'
        }`}
      >
        <span
          className={`absolute top-[2px] h-2.5 w-2.5 rounded-[1px] transition-all ${
            checked ? 'left-[14px] bg-accent-ink' : 'left-[2px] bg-muted'
          }`}
        />
      </span>
    </button>
  );
}

export function Select({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className={disabled ? 'opacity-40' : undefined}>
      <label htmlFor={id} className={`mb-1.5 block ${LABEL}`}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="h-7 w-full rounded-[3px] border border-line bg-panel px-2 text-xs text-ink hover:border-muted"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function ColorField({
  label,
  value,
  swatches,
  onChange,
}: {
  label: string;
  value: string;
  swatches: readonly string[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={`mb-1.5 block ${LABEL}`}>
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input id={id} type="color" className="well h-6 w-6 shrink-0" value={value} onChange={(e) => onChange(e.target.value)} />
        <span className="w-[58px] text-xs tabular-nums text-ink">{value}</span>
        <div className="ml-auto flex gap-1">
          {swatches.map((swatch) => (
            <button
              key={swatch}
              type="button"
              title={swatch}
              aria-label={`${label} ${swatch}`}
              aria-pressed={swatch === value}
              onClick={() => onChange(swatch)}
              style={{ background: swatch }}
              className={`h-[18px] w-[18px] rounded-[3px] border ${swatch === value ? 'border-accent' : 'border-line hover:border-muted'}`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
