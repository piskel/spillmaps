export type Shape = 'circle' | 'square' | 'hexagon';
export type TextMode = 'plate' | 'rim' | 'none';

/** Every setting of a coaster. Kept flat so it serialises straight into the URL. */
export interface Params {
  // location
  lat: number;
  lon: number;
  /** ground distance (m) covered by the full width of the coaster */
  span: number;
  // body
  shape: Shape;
  size: number;
  corner: number;
  baseT: number;
  rimW: number;
  rimH: number;
  // terrain
  relief: number;
  smooth: number;
  terraces: number;
  // features
  water: boolean;
  waterDepth: number;
  streets: boolean;
  /** 0 = automatic, 1..4 = major roads only .. everything */
  streetLevel: number;
  streetW: number;
  streetH: number;
  // text
  textMode: TextMode;
  title: string;
  subtitle: string;
  autoSub: boolean;
  font: number;
  upper: boolean;
  textH: number;
  plateH: number;
  // colours
  colorCount: number;
  c0: string;
  c1: string;
  c2: string;
  c3: string;
  sLand: number;
  sWater: number;
  sStreets: number;
  sFrame: number;
  sText: number;
  inlay: number;
}

export const DEFAULTS: Params = {
  lat: 47.13397,
  lon: 7.24045,
  span: 3000,
  shape: 'circle',
  size: 95,
  corner: 10,
  baseT: 1.6,
  rimW: 8,
  rimH: 0.6,
  relief: 2.4,
  smooth: 0.5,
  terraces: 0,
  water: true,
  waterDepth: 0.2,
  streets: true,
  streetLevel: 4,
  streetW: 1,
  streetH: 0.2,
  textMode: 'rim',
  title: 'Biel',
  subtitle: '',
  autoSub: true,
  font: 0,
  upper: true,
  textH: 0.4,
  plateH: 20,
  colorCount: 2,
  c0: '#f2efe8',
  c1: '#1f3a5f',
  c2: '#c8553d',
  c3: '#2f6f4f',
  sLand: 0,
  sWater: 1,
  sStreets: 1,
  sFrame: 0,
  sText: 1,
  inlay: 0.2,
};

export const FONTS = [
  { name: 'Inter', family: 'Inter', weight: 800 },
  { name: 'Bebas Neue', family: 'Bebas Neue', weight: 400 },
  { name: 'DM Serif', family: 'DM Serif Display', weight: 400 },
  { name: 'Space Mono', family: 'Space Mono', weight: 700 },
];

export function paletteOf(p: Params): string[] {
  return [p.c0, p.c1, p.c2, p.c3].slice(0, p.colorCount);
}

export function formatCoords(lat: number, lon: number): string {
  const f = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(4)}° ${v >= 0 ? pos : neg}`;
  return `${f(lat, 'N', 'S')}  ${f(lon, 'E', 'W')}`;
}

export function subtitleOf(p: Params): string {
  return p.autoSub ? formatCoords(p.lat, p.lon) : p.subtitle;
}

/** Street detail actually used, resolving the automatic setting from the map scale. */
export function streetLevelOf(p: Params, span = p.span): number {
  if (p.streetLevel > 0) return p.streetLevel;
  const mPerMm = span / p.size;
  return mPerMm < 45 ? 3 : mPerMm < 130 ? 2 : 1;
}

// ---- URL (de)serialisation -------------------------------------------------

/**
 * The address bar only carries what differs from the defaults. A link meant for someone else is
 * written out in `full`, so it keeps describing the same design if the defaults change later.
 */
export function paramsToHash(p: Params, full = false): string {
  const q = new URLSearchParams();
  for (const k of Object.keys(DEFAULTS) as (keyof Params)[]) {
    const v = p[k];
    if (!full && v === DEFAULTS[k]) continue;
    q.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
  }
  return q.toString();
}

export function paramsFromHash(hash: string): Params {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const out: Record<string, unknown> = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS) as (keyof Params)[]) {
    const raw = q.get(k);
    if (raw === null) continue;
    const d = DEFAULTS[k];
    if (typeof d === 'number') {
      const n = Number(raw);
      if (Number.isFinite(n)) out[k] = n;
    } else if (typeof d === 'boolean') {
      out[k] = raw === '1';
    } else {
      out[k] = raw;
    }
  }
  const p = out as unknown as Params;
  if (!['circle', 'square', 'hexagon'].includes(p.shape)) p.shape = DEFAULTS.shape;
  if (!['plate', 'rim', 'none'].includes(p.textMode)) p.textMode = DEFAULTS.textMode;
  p.colorCount = Math.min(4, Math.max(1, Math.round(p.colorCount)));
  p.lat = Math.min(84, Math.max(-84, p.lat));
  p.span = Math.min(200000, Math.max(300, p.span));
  p.size = Math.min(150, Math.max(50, p.size));
  p.baseT = Math.min(6, Math.max(0.2, p.baseT));
  p.waterDepth = Math.min(1, Math.max(0, p.waterDepth));
  p.font = Math.min(FONTS.length - 1, Math.max(0, Math.round(p.font)));
  for (const k of ['c0', 'c1', 'c2', 'c3'] as const) if (!/^#[0-9a-f]{6}$/i.test(p[k])) p[k] = DEFAULTS[k];
  return p;
}
