import { CHARSETS, CHARSET_LABELS, type CharsetName, type Dither, type Mode } from '@ascii-studio/core';
import { BG_SWATCHES, FG_SWATCHES, FONTS, PRESETS } from '../lib/presets';
import { useStore } from '../store';
import { ColorField, Section, Segmented, Select, Slider, Toggle } from './ui';

const MODES: ReadonlyArray<{ value: Mode; label: string; hint: string }> = [
  { value: 'luminance', label: 'Ramp', hint: 'Brightness picks the character.' },
  { value: 'edges', label: 'Edges', hint: 'The ramp, with line characters traced along edges.' },
  { value: 'shape', label: 'Shape', hint: 'Each cell gets the glyph whose shape fits it best. Works best with a large character set.' },
  { value: 'braille', label: 'Braille', hint: 'Eight dots per character: the finest detail, one colour per cell.' },
];

const DITHERS: ReadonlyArray<{ value: Dither; label: string }> = [
  { value: 'none', label: 'Off' },
  { value: 'floyd', label: 'Diffuse' },
  { value: 'ordered', label: 'Ordered' },
];

const CHARSET_OPTIONS = [
  ...(Object.keys(CHARSETS) as CharsetName[]).map((name) => ({ value: name as string, label: CHARSET_LABELS[name] })),
  { value: 'custom', label: 'Custom' },
];

const signed = (value: number) => `${value > 0 ? '+' : ''}${Math.round(value * 100)}`;
const percent = (value: number) => `${Math.round(value * 100)}%`;

export function Settings() {
  const s = useStore((state) => state.settings);
  const preset = useStore((state) => state.preset);
  const update = useStore((state) => state.update);
  const applyPreset = useStore((state) => state.applyPreset);

  const charsetName = (Object.keys(CHARSETS) as CharsetName[]).find((name) => CHARSETS[name] === s.charset) ?? 'custom';
  const mode = MODES.find((m) => m.value === s.mode)!;

  return (
    <>
      <Section title="Look">
        <div className="grid grid-cols-2 gap-1.5">
          {PRESETS.map((p) => {
            const active = p.id === preset;
            return (
              <button
                key={p.id}
                type="button"
                title={p.hint}
                aria-pressed={active}
                onClick={() => applyPreset(p.id)}
                className={`h-7 rounded-[3px] border px-2 text-left text-[11px] font-bold uppercase tracking-[0.06em] transition-colors ${
                  active ? 'border-accent text-accent' : 'border-line text-soft hover:border-muted hover:text-ink'
                }`}
              >
                {p.name}
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Characters">
        <Slider label="Width" value={s.width} min={20} max={300} step={2} format={(v) => `${v} cols`} onChange={(width) => update({ width })} />
        <div>
          <Segmented label="Method" value={s.mode} options={MODES} onChange={(value) => update({ mode: value })} />
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted">{mode.hint}</p>
        </div>
        {s.mode === 'edges' && (
          <Slider
            label="Edge threshold"
            value={s.edgeThreshold}
            min={0.04}
            max={0.5}
            step={0.01}
            format={(v) => v.toFixed(2)}
            onChange={(edgeThreshold) => update({ edgeThreshold })}
          />
        )}
        {s.mode !== 'braille' && (
          <div className="space-y-2">
            <Select
              label="Character set"
              value={charsetName}
              options={CHARSET_OPTIONS}
              onChange={(name) => {
                if (name !== 'custom') update({ charset: CHARSETS[name as CharsetName] });
              }}
            />
            <input
              type="text"
              aria-label="Characters, from least ink to most"
              spellCheck={false}
              autoComplete="off"
              value={s.charset}
              onChange={(event) => update({ charset: event.target.value })}
              className="h-7 w-full rounded-[3px] border border-line bg-night px-2 text-base text-ink hover:border-muted lg:text-xs"
            />
            <p className="text-[11px] leading-relaxed text-muted">
              {s.mode === 'shape' ? 'Any order: shape matching ignores it.' : 'Ordered from least ink to most.'}
            </p>
          </div>
        )}
      </Section>

      <Section title="Tone">
        <Slider label="Brightness" value={s.brightness} min={-1} max={1} step={0.02} format={signed} onChange={(brightness) => update({ brightness })} />
        <Slider label="Contrast" value={s.contrast} min={-0.9} max={0.9} step={0.02} format={signed} onChange={(contrast) => update({ contrast })} />
        <Slider label="Gamma" value={s.gamma} min={0.3} max={3} step={0.05} format={(v) => v.toFixed(2)} onChange={(gamma) => update({ gamma })} />
        <Segmented
          label="Dither"
          value={s.dither}
          options={DITHERS}
          disabled={s.mode === 'shape'}
          onChange={(dither) => update({ dither })}
        />
        <Toggle label="Invert" checked={s.invert} onChange={(invert) => update({ invert })} />
        <Toggle label="Equalise histogram" checked={s.equalize} onChange={(equalize) => update({ equalize })} />
      </Section>

      <Section title="Colour">
        <Segmented
          label="Text colour"
          hideLabel
          value={s.color ? 'color' : 'mono'}
          options={[
            { value: 'color', label: 'From image' },
            { value: 'mono', label: 'One colour' },
          ]}
          onChange={(value) => update({ color: value === 'color' })}
        />
        {s.color ? (
          <Slider label="Colour boost" value={s.colorBoost} min={0} max={1} step={0.02} format={percent} onChange={(colorBoost) => update({ colorBoost })} />
        ) : (
          <ColorField label="Text" value={s.fg} swatches={FG_SWATCHES} onChange={(fg) => update({ fg })} />
        )}
        <ColorField label="Background" value={s.bg} swatches={BG_SWATCHES} onChange={(bg) => update({ bg })} />
      </Section>

      <Section title="Type">
        <Select
          label="Font"
          value={s.font}
          options={FONTS}
          disabled={s.mode === 'braille'}
          onChange={(font) => update({ font })}
        />
        <Segmented
          label="Weight"
          value={s.fontWeight}
          disabled={s.mode === 'braille'}
          options={[
            { value: 400, label: 'Regular' },
            { value: 700, label: 'Bold' },
          ]}
          onChange={(fontWeight) => update({ fontWeight })}
        />
        <Slider label="Font size" value={s.fontSize} min={4} max={24} step={1} format={(v) => `${v} px`} onChange={(fontSize) => update({ fontSize })} />
        <Slider label="Line height" value={s.lineHeight} min={0.7} max={1.6} step={0.05} format={(v) => v.toFixed(2)} onChange={(lineHeight) => update({ lineHeight })} />
        <Slider label="Letter spacing" value={s.spacing} min={0} max={0.6} step={0.02} format={(v) => `${v.toFixed(2)} em`} onChange={(spacing) => update({ spacing })} />
        <p className="text-[11px] leading-relaxed text-muted">
          Font size sets the resolution of exported images. The preview scales to fit either way.
        </p>
      </Section>
    </>
  );
}
