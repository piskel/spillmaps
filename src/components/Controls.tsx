import { FONTS, paletteOf, streetLevelOf, subtitleOf, type Params, type Shape, type TextMode } from '../types';
import { Search, type Place } from './Search';
import { CommitInput, Section, Segmented, Slider, SlotPicker, Toggle } from './ui';

interface Props {
  params: Params;
  set: (patch: Partial<Params>) => void;
}

const LEVEL_NAMES = ['', 'main roads', 'main + secondary roads', 'all streets', 'streets + paths'];

function formatSpan(m: number): string {
  return m >= 10000 ? `${(m / 1000).toFixed(0)} km` : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m.toFixed(0)} m`;
}

export function Controls({ params: p, set }: Props) {
  const palette = paletteOf(p);
  const num = (key: 'lat' | 'lon', lo: number, hi: number) => (raw: string) => {
    const v = Number(raw.replace(',', '.'));
    if (Number.isFinite(v)) set({ [key]: Math.min(hi, Math.max(lo, v)) });
  };
  const pick = (place: Place) =>
    set({ lat: place.lat, lon: place.lon, title: place.name, ...(place.span ? { span: Math.round(place.span) } : {}) });

  return (
    <div className="controls">
      <Section title="Location">
        <Search onPick={pick} />
        <div className="row-2">
          <CommitInput label="Latitude" inputMode="decimal" value={p.lat.toFixed(5)} onCommit={num('lat', -84, 84)} />
          <CommitInput label="Longitude" inputMode="decimal" value={p.lon.toFixed(5)} onCommit={num('lon', -180, 180)} />
        </div>
        <Slider
          label="Area width"
          min={Math.log10(500)}
          max={Math.log10(150000)}
          step={0.005}
          value={Math.log10(p.span)}
          format={() => `${formatSpan(p.span)} · 1 mm = ${formatSpan(p.span / p.size)}`}
          onChange={(v) => set({ span: Math.round(10 ** v) })}
        />
      </Section>

      <Section title="Shape">
        <Segmented<Shape>
          value={p.shape}
          options={[
            { value: 'circle', label: 'Round' },
            { value: 'square', label: 'Square' },
            { value: 'hexagon', label: 'Hexagon' },
          ]}
          onChange={(shape) => set({ shape })}
        />
        <Slider label="Size" unit="mm" min={60} max={150} step={1} value={p.size} onChange={(size) => set({ size })} />
        {p.shape === 'square' && (
          <Slider label="Corner radius" unit="mm" min={0} max={30} step={1} value={p.corner} onChange={(corner) => set({ corner })} />
        )}
        <Slider label="Base thickness" unit="mm" min={1.6} max={5} step={0.2} value={p.baseT} onChange={(baseT) => set({ baseT })} />
        <Slider label="Rim width" unit="mm" min={0} max={12} step={0.5} value={p.rimW} onChange={(rimW) => set({ rimW })} />
        {p.rimW > 0 && (
          <Slider label="Rim height above terrain" unit="mm" min={0} max={2} step={0.1} value={p.rimH} onChange={(rimH) => set({ rimH })} />
        )}
      </Section>

      <Section title="Terrain">
        <Slider label="Relief height" unit="mm" min={0} max={6} step={0.1} value={p.relief} onChange={(relief) => set({ relief })} />
        <Slider label="Smoothing" unit="mm" min={0} max={4} step={0.1} value={p.smooth} onChange={(smooth) => set({ smooth })} />
        <Slider
          label="Terraces"
          min={0}
          max={14}
          step={1}
          value={p.terraces < 2 ? 0 : p.terraces}
          format={(v) => (v < 2 ? 'Off — smooth' : `${v} levels`)}
          onChange={(v) => set({ terraces: v < 2 ? (v === 1 && p.terraces < 2 ? 2 : 0) : v })}
        />
      </Section>

      <Section title="Water and streets">
        <Toggle label="Water" value={p.water} onChange={(water) => set({ water })} />
        {p.water && (
          <Slider label="Water depth" unit="mm" min={0} max={1} step={0.1} value={p.waterDepth} onChange={(waterDepth) => set({ waterDepth })} />
        )}
        <Toggle label="Streets" value={p.streets} onChange={(streets) => set({ streets })} />
        {p.streets && (
          <>
            <label className="field">
              <span className="field-head">
                <span>Street detail</span>
              </span>
              <select value={p.streetLevel} onChange={(e) => set({ streetLevel: Number(e.target.value) })}>
                <option value={0}>Automatic ({LEVEL_NAMES[streetLevelOf(p)]})</option>
                <option value={1}>Main roads</option>
                <option value={2}>Main + secondary roads</option>
                <option value={3}>All streets</option>
                <option value={4}>Streets + paths</option>
              </select>
            </label>
            <Slider
              label="Line width"
              min={0.6}
              max={2.2}
              step={0.1}
              value={p.streetW}
              format={(v) => `${v.toFixed(1)}×`}
              onChange={(streetW) => set({ streetW })}
            />
            <Slider
              label="Street height"
              min={-0.6}
              max={0.8}
              step={0.1}
              value={p.streetH}
              format={(v) => (Math.abs(v) < 0.05 ? 'Flush' : `${v > 0 ? 'Raised' : 'Sunk'} ${Math.abs(v).toFixed(1)} mm`)}
              onChange={(streetH) => set({ streetH: Math.abs(streetH) < 0.05 ? 0 : streetH })}
            />
          </>
        )}
      </Section>

      <Section title="Text">
        <Segmented<TextMode>
          value={p.textMode}
          options={[
            { value: 'plate', label: 'Banner' },
            { value: 'rim', label: 'On the rim' },
            { value: 'none', label: 'None' },
          ]}
          onChange={(textMode) => set(textMode === 'rim' && p.rimW < 7 ? { textMode, rimW: 8 } : { textMode })}
        />
        {p.textMode !== 'none' && (
          <>
            <label className="field">
              <span className="field-head">
                <span>Title</span>
              </span>
              <input type="text" value={p.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} />
            </label>
            <label className="field">
              <span className="field-head">
                <span>Second line</span>
              </span>
              <input
                type="text"
                value={subtitleOf(p)}
                maxLength={48}
                disabled={p.autoSub}
                onChange={(e) => set({ subtitle: e.target.value })}
              />
            </label>
            <Toggle
              label="Use the coordinates as second line"
              value={p.autoSub}
              onChange={(autoSub) => set(autoSub ? { autoSub } : { autoSub, subtitle: p.subtitle || subtitleOf(p) })}
            />
            <label className="field">
              <span className="field-head">
                <span>Font</span>
              </span>
              <select value={p.font} onChange={(e) => set({ font: Number(e.target.value) })}>
                {FONTS.map((f, i) => (
                  <option key={f.name} value={i}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <Toggle label="Uppercase" value={p.upper} onChange={(upper) => set({ upper })} />
            {p.textMode === 'plate' && (
              <Slider label="Banner height" unit="mm" min={10} max={40} step={1} value={p.plateH} onChange={(plateH) => set({ plateH })} />
            )}
            <Slider
              label="Text height"
              min={-0.6}
              max={0.8}
              step={0.1}
              value={p.textH}
              format={(v) => (Math.abs(v) < 0.05 ? 'Flush' : `${v > 0 ? 'Raised' : 'Engraved'} ${Math.abs(v).toFixed(1)} mm`)}
              onChange={(textH) => set({ textH: Math.abs(textH) < 0.05 ? 0 : textH })}
            />
          </>
        )}
      </Section>

      <Section title="Colours">
        <Segmented<number>
          label="Filaments"
          value={p.colorCount}
          options={[1, 2, 3, 4].map((n) => ({ value: n, label: String(n) }))}
          onChange={(colorCount) => set({ colorCount })}
        />
        <div className="swatches">
          {palette.map((c, i) => (
            <label key={i} className="swatch">
              <input
                type="color"
                value={c}
                aria-label={`Colour ${i + 1}`}
                onChange={(e) => set({ [`c${i}`]: e.target.value } as Partial<Params>)}
              />
              <span>{i + 1}</span>
            </label>
          ))}
        </div>
        {p.colorCount > 1 && (
          <>
            <SlotPicker label="Land" value={p.sLand} palette={palette} onChange={(sLand) => set({ sLand })} />
            {p.water && <SlotPicker label="Water" value={p.sWater} palette={palette} onChange={(sWater) => set({ sWater })} />}
            {p.streets && (
              <SlotPicker label="Streets" value={p.sStreets} palette={palette} onChange={(sStreets) => set({ sStreets })} />
            )}
            <SlotPicker
              label={p.textMode === 'plate' ? 'Rim and banner' : 'Rim'}
              value={p.sFrame}
              palette={palette}
              onChange={(sFrame) => set({ sFrame })}
            />
            {p.textMode !== 'none' && (
              <SlotPicker label="Text" value={p.sText} palette={palette} onChange={(sText) => set({ sText })} />
            )}
            <Slider label="Colour depth" unit="mm" min={0.2} max={1.6} step={0.1} value={p.inlay} onChange={(inlay) => set({ inlay })} />
            <p className="hint">
              The land colour is the body of the coaster. Other colours are inlaid this deep from the surface, so only
              the top layers need a filament change.
            </p>
          </>
        )}
      </Section>
    </div>
  );
}
