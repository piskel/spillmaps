import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Controls } from './components/Controls';
import { MapPicker } from './components/MapPicker';
import { Preview } from './components/Preview';
import { Segmented } from './components/ui';
import { build3mf, buildStl, download, openEdges } from './lib/export';
import { worldBox } from './lib/geo';
import { buildModel, type MapData, type Model } from './lib/model';
import { loadElevation } from './lib/terrain';
import { loadVector } from './lib/vector';
import { DEFAULTS, FONTS, paletteOf, paramsFromHash, paramsToHash, type Params } from './types';

const PREVIEW_N = 360;
const EXPORT_N = 512;

type Status = 'loading' | 'ready' | 'partial' | 'error';

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

export function App() {
  const [params, setParams] = useState<Params>(() => paramsFromHash(window.location.hash));
  const [data, setData] = useState<MapData | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [model, setModel] = useState<Model | null>(null);
  const [fontsReady, setFontsReady] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [shared, setShared] = useState<'copied' | 'failed' | null>(null);
  const sharedTimer = useRef(0);
  // phones show one view at a time above the settings
  const [view, setView] = useState<'map' | 'preview'>('map');
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const set = useCallback((patch: Partial<Params>) => setParams((p) => ({ ...p, ...patch })), []);

  const onMove = useCallback((lat: number, lon: number, span: number) => {
    setParams((p) => {
      const same =
        Math.abs(p.lat - lat) < 3e-6 && Math.abs(p.lon - lon) < 3e-6 && Math.abs(p.span - span) / p.span < 3e-3;
      if (same) return p;
      return { ...p, lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)), span: Math.round(span) };
    });
  }, []);

  // canvas text needs the fonts to be loaded before it can be rasterised
  useEffect(() => {
    Promise.allSettled(FONTS.map((f) => document.fonts.load(`${f.weight} 32px "${f.family}"`))).then(() =>
      setFontsReady((n) => n + 1),
    );
  }, []);

  // share-able URL
  useEffect(() => {
    const t = setTimeout(() => {
      const hash = paramsToHash(params);
      history.replaceState(null, '', hash ? `#${hash}` : window.location.pathname + window.location.search);
    }, 400);
    return () => clearTimeout(t);
  }, [params]);

  // a design link pasted into the address bar of an open tab
  useEffect(() => {
    const onHash = () => setParams(paramsFromHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // map data for the framed area
  const { lat, lon, span } = params;
  useEffect(() => {
    let stale = false;
    setStatus('loading');
    const timer = setTimeout(async () => {
      const box = worldBox(lat, lon, span);
      const [elev, vec] = await Promise.allSettled([loadElevation(box), loadVector(box)]);
      if (stale) return;
      setData({
        box,
        elev: elev.status === 'fulfilled' ? elev.value : null,
        vec: vec.status === 'fulfilled' ? vec.value : null,
      });
      const ok = Number(elev.status === 'fulfilled') + Number(vec.status === 'fulfilled');
      setStatus(ok === 2 ? 'ready' : ok === 1 ? 'partial' : 'error');
    }, 350);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [lat, lon, span]);

  // rebuild the preview mesh
  useEffect(() => {
    const t = setTimeout(() => setModel(buildModel(params, data, PREVIEW_N)), 40);
    return () => clearTimeout(t);
  }, [params, data, fontsReady]);

  const palette = useMemo(() => paletteOf(params), [params.colorCount, params.c0, params.c1, params.c2, params.c3]);

  const exportFile = async (kind: '3mf' | 'stl') => {
    setBusy(kind);
    await nextFrame();
    try {
      const p = paramsRef.current;
      const name =
        (p.title || 'coaster')
          .normalize('NFKD')
          .replace(/[^\w\s-]/g, '')
          .trim()
          .replace(/\s+/g, '-')
          .toLowerCase() || 'coaster';
      const full = buildModel(p, data, EXPORT_N, kind === 'stl');
      if (kind === '3mf') download(build3mf(full.bodies, paletteOf(p), p.title || 'Coaster'), `spillmap-${name}.3mf`);
      else download(buildStl(full.bodies), `spillmap-${name}.stl`);
    } finally {
      setBusy(null);
    }
  };

  // hand the design to someone else: the system share sheet on phones, the clipboard elsewhere
  const share = async () => {
    const p = paramsRef.current;
    const url = `${window.location.origin}${window.location.pathname}${window.location.search}#${paramsToHash(p, true)}`;
    const done = (state: 'copied' | 'failed') => {
      setShared(state);
      clearTimeout(sharedTimer.current);
      sharedTimer.current = window.setTimeout(() => setShared(null), 2200);
    };
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: p.title ? `${p.title} · Spillmaps` : 'Spillmaps', url });
        return;
      } catch (e) {
        if ((e as DOMException).name === 'AbortError') return; // sheet dismissed
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      done('copied');
    } catch {
      // no clipboard access (insecure origin, denied permission): let the user copy it by hand
      window.prompt('Copy this link to share your design', url);
      done('failed');
    }
  };

  // dev-only hook for checking the generated geometry from the console
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as Record<string, unknown>).__spill = {
      check: (n = EXPORT_N, single = false) =>
        buildModel(paramsRef.current, data, n, single).bodies.map((b) => ({
          slot: b.slot,
          triangles: b.positions.length / 9,
          openEdges: openEdges(b.positions),
        })),
      build: (n = EXPORT_N, single = false) => buildModel(paramsRef.current, data, n, single),
      set,
    };
  }, [data, set]);

  const info = model?.info;
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar-scroll">
          <header className="brand">
            <svg viewBox="0 0 32 32" aria-hidden>
              <circle cx="16" cy="16" r="15" fill="var(--ink)" />
              <g fill="none" stroke="var(--paper)" strokeWidth="1.6" strokeLinecap="round">
                <path d="M5 20c4-6 7-1 10-5s6-6 12-3" />
                <path d="M7 25c4-4 7 0 10-3s6-4 9-3" />
                <path d="M6 14c3-4 6-1 8-4s5-4 9-3" />
              </g>
            </svg>
            <div>
              <h1>Spillmaps</h1>
              <p>Topographic coasters, ready to print</p>
            </div>
          </header>
          <Controls params={params} set={set} />
          <div className="actions">
            <div className="export-row">
              <button className="ghost-btn" disabled={!!busy} onClick={() => exportFile('stl')}>
                {busy === 'stl' ? 'Preparing…' : 'STL · single colour'}
              </button>
              <button className="ghost-btn" onClick={() => setParams({ ...DEFAULTS, lat, lon, span, title: params.title })}>
                Reset design
              </button>
            </div>
            <button className="ghost-btn" onClick={share}>
              <span aria-live="polite">{shared === 'copied' ? 'Link copied ✓' : 'Share design'}</span>
            </button>
          </div>
        </div>
        <footer className="export">
          <button className="primary-btn" disabled={!!busy} onClick={() => exportFile('3mf')}>
            {busy === '3mf' ? 'Preparing…' : `Download 3MF${params.colorCount > 1 ? ' · multicolour' : ''}`}
          </button>
        </footer>
      </aside>
      <main className={`stage show-${view}`}>
        <MapPicker params={params} onMove={onMove} />
        <section className="preview-wrap">
          <Preview model={model} palette={palette} size={params.size} />
          <div className="panel-tag">
            {status === 'loading' && <span className="chip busy">Loading map data…</span>}
            {status === 'partial' && <span className="chip warn">Some map data could not be loaded</span>}
            {status === 'error' && <span className="chip warn">Map data unavailable — check your connection</span>}
            {status !== 'loading' && info && (
              <span className="chip">
                {params.size} mm wide · {info.height.toFixed(1)} mm tall
                {info.hasTerrain &&
                  ` · ${Math.round(info.elevMin)}–${Math.round(info.elevMax)} m · relief ×${info.exaggeration.toFixed(1)}`}
              </span>
            )}
          </div>
        </section>
        <div className="view-switch">
          <Segmented
            value={view}
            options={[
              { value: 'map', label: 'Map' },
              { value: 'preview', label: 'Preview' },
            ]}
            onChange={setView}
          />
        </div>
      </main>
    </div>
  );
}
