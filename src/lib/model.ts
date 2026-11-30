import { FONTS, streetLevelOf, subtitleOf, type Params } from '../types';
import type { WorldBox } from './geo';
import { meshColumns } from './mesh';
import { halfHeight, sdf } from './shape';
import { sampleElevation, type ElevationGrid } from './terrain';
import type { VectorData } from './vector';

export interface MapData {
  box: WorldBox;
  elev: ElevationGrid | null;
  vec: VectorData | null;
}

export interface Body {
  /** palette index this body is printed in */
  slot: number;
  /** triangle soup, 9 floats per triangle (mm) */
  positions: Float32Array;
}

export interface ModelInfo {
  elevMin: number;
  elevMax: number;
  /** vertical exaggeration of the relief compared to the horizontal scale */
  exaggeration: number;
  height: number;
  triangles: number;
  hasTerrain: boolean;
}

export interface Model {
  bodies: Body[];
  info: ModelInfo;
}

const OUT = 0;
const LAND = 1;
const WATER = 2;
const STREET = 3;
const RIM = 4;
const PLATE = 5;
const TEXT = 6;

const MIN_FLOOR = 0.4; // an inlay never cuts closer than this to the underside (less on a thinner base)
const MIN_SKIN = 0.2; // one print layer: nothing is ever thinner than this
const MAX_EXAGGERATION = 12;

const ROAD_LEVEL: Record<string, number> = {
  motorway: 1,
  trunk: 1,
  primary: 1,
  secondary: 2,
  tertiary: 2,
  minor: 3,
  busway: 3,
  service: 4,
  track: 4,
  path: 4,
  raceway: 4,
};
const ROAD_WIDTH = [0, 0.95, 0.75, 0.55, 0.45]; // mm, by level

type Ctx = CanvasRenderingContext2D;

function makeCanvas(N: number): Ctx {
  const cv = document.createElement('canvas');
  cv.width = N;
  cv.height = N;
  return cv.getContext('2d', { willReadFrequently: true })!;
}

/**
 * A scalar field sampled at cell centres, padded by one cell on every side
 * (index (j + 1) * (N + 2) + i + 1). Positive means "inside the feature"; the
 * feature's true outline is where the field crosses zero, which lets the mesh
 * follow it smoothly instead of in grid-sized steps.
 */
type Field = Float32Array;

/** Reads a canvas back as a coverage field, flipped so that row 0 is the south edge. */
function readField(ctx: Ctx, N: number): Field {
  const px = ctx.getImageData(0, 0, N, N).data;
  const W = N + 2;
  const out = new Float32Array(W * W).fill(-0.5);
  for (let r = 0; r < N; r++) {
    const j = N - 1 - r;
    for (let i = 0; i < N; i++) out[(j + 1) * W + i + 1] = (px[(r * N + i) * 4 + 3] - 127.5) / 255;
  }
  return out;
}

/**
 * Moves each grid vertex onto the outline that passes through its
 * neighbourhood (surface nets): the vertex goes to the average of the points
 * where the field changes sign between the four surrounding cell centres.
 * `fields` are in priority order; the first one with an outline nearby wins.
 */
function smoothVertices(N: number, cell: number, fields: Field[]): { vx: Float32Array; vy: Float32Array } {
  const V = N + 1;
  const W = N + 2;
  const half = (N * cell) / 2;
  const vx = new Float32Array(V * V);
  const vy = new Float32Array(V * V);
  const MAX = 0.9; // keep clear of the neighbouring vertices
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < V; i++) {
      let dx = 0;
      let dy = 0;
      const k = j * W + i;
      for (const f of fields) {
        const a = f[k]; // south-west cell
        const b = f[k + 1]; // south-east
        const d = f[k + W]; // north-west
        const c = f[k + W + 1]; // north-east
        const sa = a > 0;
        const sb = b > 0;
        const sc = c > 0;
        const sd = d > 0;
        if (sa === sb && sa === sc && sa === sd) continue;
        let sx = 0;
        let sy = 0;
        let n = 0;
        if (sa !== sb) {
          sx += a / (a - b);
          n++;
        }
        if (sb !== sc) {
          sx += 1;
          sy += b / (b - c);
          n++;
        }
        if (sd !== sc) {
          sx += d / (d - c);
          sy += 1;
          n++;
        }
        if (sa !== sd) {
          sy += a / (a - d);
          n++;
        }
        dx = (sx / n - 0.5) * MAX;
        dy = (sy / n - 0.5) * MAX;
        break;
      }
      vx[j * V + i] = (i + dx) * cell - half;
      vy[j * V + i] = (j + dy) * cell - half;
    }
  }
  return { vx, vy };
}

function tracePath(ctx: Ctx, pts: Float64Array, box: WorldBox, N: number) {
  const k = N / box.size;
  ctx.moveTo((pts[0] - box.x0) * k, (pts[1] - box.y0) * k);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo((pts[i] - box.x0) * k, (pts[i + 1] - box.y0) * k);
}

function rasterWater(vec: VectorData, box: WorldBox, N: number, cell: number, widthScale: number): Field {
  const ctx = makeCanvas(N);
  ctx.fillStyle = '#000';
  for (const poly of vec.water) {
    ctx.beginPath();
    for (const ring of poly.rings) {
      tracePath(ctx, ring, box, N);
      ctx.closePath();
    }
    ctx.fill('evenodd');
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max((0.7 * widthScale) / cell, 1.6);
  ctx.beginPath();
  for (const l of vec.waterways) {
    if (l.cls !== 'river' && l.cls !== 'canal') continue;
    tracePath(ctx, l.pts, box, N);
  }
  ctx.stroke();
  return readField(ctx, N);
}

function rasterStreets(vec: VectorData, box: WorldBox, N: number, cell: number, maxLevel: number, widthScale: number): Field {
  const ctx = makeCanvas(N);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (let level = 1; level <= maxLevel; level++) {
    ctx.lineWidth = Math.max((ROAD_WIDTH[level] * widthScale) / cell, 1.6);
    ctx.beginPath();
    for (const l of vec.roads) if (ROAD_LEVEL[l.cls] === level) tracePath(ctx, l.pts, box, N);
    ctx.stroke();
  }
  return readField(ctx, N);
}

function fontSpec(p: Params, px: number): string {
  const f = FONTS[p.font] ?? FONTS[0];
  return `${f.weight} ${px}px "${f.family}"`;
}

/** Draws text with manual tracking, centred on (cx, cy). */
function spacedWidth(ctx: Ctx, text: string, tracking: number): number {
  let w = 0;
  for (const ch of text) w += ctx.measureText(ch).width + tracking;
  return w - tracking;
}

function drawSpaced(ctx: Ctx, text: string, cx: number, cy: number, tracking: number) {
  let x = cx - spacedWidth(ctx, text, tracking) / 2;
  for (const ch of text) {
    const cw = ctx.measureText(ch).width;
    ctx.fillText(ch, x + cw / 2, cy);
    x += cw + tracking;
  }
}

function fitLine(ctx: Ctx, p: Params, text: string, cx: number, cy: number, sizePx: number, availPx: number, track: number) {
  if (!text || sizePx < 2 || availPx < 4) return;
  ctx.font = fontSpec(p, sizePx);
  const wNow = spacedWidth(ctx, text, sizePx * track);
  if (wNow > availPx) {
    sizePx *= availPx / wNow;
    ctx.font = fontSpec(p, sizePx);
  }
  drawSpaced(ctx, text, cx, cy, sizePx * track);
}

/** Text along a circle, centred on the bottom (or top) of the coaster. */
function arcLine(ctx: Ctx, p: Params, text: string, c: number, r: number, sizePx: number, track: number, top: boolean) {
  if (!text) return;
  ctx.font = fontSpec(p, sizePx);
  let total = spacedWidth(ctx, text, sizePx * track);
  const maxArc = r * Math.PI * 0.9;
  if (total > maxArc) {
    sizePx *= maxArc / total;
    ctx.font = fontSpec(p, sizePx);
    total = spacedWidth(ctx, text, sizePx * track);
  }
  let acc = -total / 2;
  for (const ch of text) {
    const cw = ctx.measureText(ch).width;
    const phi = (acc + cw / 2) / r;
    ctx.save();
    if (top) {
      ctx.translate(c + r * Math.sin(phi), c - r * Math.cos(phi));
      ctx.rotate(phi);
    } else {
      ctx.translate(c + r * Math.sin(phi), c + r * Math.cos(phi));
      ctx.rotate(-phi);
    }
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    acc += cw + sizePx * track;
  }
}

function rasterText(p: Params, N: number, cell: number, cat: Uint8Array): Field {
  const ctx = makeCanvas(N);
  ctx.fillStyle = '#000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const c = N / 2;
  const hh = halfHeight(p.shape, p.size);
  const up = (s: string) => (p.upper ? s.toUpperCase() : s).trim();
  const title = up(p.title);
  const sub = up(subtitleOf(p));

  if (p.textMode === 'plate') {
    const yb = -hh + p.rimW; // bottom of the plate, mm
    // narrowest free width (px) of the plate over a band of rows
    const avail = (yMid: number, hMm: number) => {
      const j0 = Math.max(0, Math.floor((yMid - hMm / 2 + p.size / 2) / cell));
      const j1 = Math.min(N - 1, Math.ceil((yMid + hMm / 2 + p.size / 2) / cell));
      let min = N;
      for (let j = j0; j <= j1; j++) {
        let n = 0;
        for (let i = 0; i < N; i++) if (cat[j * N + i] === PLATE) n++;
        if (n < min) min = n;
      }
      return min * 0.86;
    };
    const line = (text: string, yMid: number, hMm: number, track: number) => {
      fitLine(ctx, p, text, c, (p.size / 2 - yMid) / cell, (hMm * 1.25) / cell, avail(yMid, hMm), track);
    };
    if (title && sub) {
      line(title, yb + p.plateH * 0.63, p.plateH * 0.36, 0.06);
      line(sub, yb + p.plateH * 0.27, p.plateH * 0.15, 0.04);
    } else if (title || sub) {
      line(title || sub, yb + p.plateH * 0.54, p.plateH * 0.4, 0.06);
    }
  } else if (p.textMode === 'rim' && p.rimW > 1) {
    const sizePx = (p.rimW * 0.66) / cell;
    if (p.shape === 'circle') {
      const r = (p.size / 2 - p.rimW / 2) / cell;
      arcLine(ctx, p, title, c, r, sizePx, 0.08, false);
      arcLine(ctx, p, sub, c, r, sizePx * 0.82, 0.06, true);
    } else {
      const edge = p.shape === 'hexagon' ? p.size / 2 : p.size - 2 * Math.min(p.corner, p.size / 2);
      const availPx = ((edge - p.rimW) * 0.92) / cell;
      const off = (hh - p.rimW / 2) / cell;
      fitLine(ctx, p, title, c, c + off, sizePx, availPx, 0.08);
      fitLine(ctx, p, sub, c, c - off, sizePx * 0.82, availPx, 0.06);
    }
  }
  return readField(ctx, N);
}

function boxBlur(src: Float32Array, V: number, radius: number): Float32Array {
  const r = Math.round(radius);
  if (r < 1) return src;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const pass = (a: Float32Array, b: Float32Array, stride: number, lineStride: number) => {
    const norm = 1 / (2 * r + 1);
    for (let l = 0; l < V; l++) {
      const base = l * lineStride;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += a[base + Math.min(V - 1, Math.max(0, k)) * stride];
      for (let k = 0; k < V; k++) {
        b[base + k * stride] = sum * norm;
        sum += a[base + Math.min(V - 1, k + r + 1) * stride] - a[base + Math.max(0, k - r) * stride];
      }
    }
  };
  // two box passes per axis ≈ a triangular (near-gaussian) kernel
  pass(src, tmp, 1, V);
  pass(tmp, out, 1, V);
  pass(out, tmp, V, 1);
  pass(tmp, out, V, 1);
  return out;
}

/**
 * Builds the printable bodies of a coaster.
 * @param N       grid resolution (cells across the coaster)
 * @param single  merge everything into one body (for single-colour STL)
 */
export function buildModel(p: Params, data: MapData | null, N: number, single = false): Model {
  const size = p.size;
  const cell = size / N;
  const half = size / 2;
  const hh = halfHeight(p.shape, size);
  const rimW = Math.max(0, p.rimW);
  const plateOn = p.textMode === 'plate';
  const plateTop = -hh + rimW + p.plateH;

  // ---- 1. what is each cell? ----------------------------------------------
  // Every boundary is described by a field whose zero crossing is the true
  // outline; cells are classified by its sign at their centre.
  const W = N + 2;
  const fOutline = new Float32Array(W * W);
  const fInner = new Float32Array(W * W); // inside the rim
  const fMap = new Float32Array(W * W); // above the banner
  for (let jj = 0; jj < W; jj++) {
    const y = (jj - 0.5) * cell - half;
    for (let ii = 0; ii < W; ii++) {
      const d = sdf(p.shape, size, p.corner, (ii - 0.5) * cell - half, y);
      fOutline[jj * W + ii] = -d;
      fInner[jj * W + ii] = -d - rimW;
      fMap[jj * W + ii] = y - plateTop;
    }
  }
  const pad = (i: number, j: number) => (j + 1) * W + i + 1;
  const cat = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const k = pad(i, j);
      if (fOutline[k] <= 0) continue;
      cat[j * N + i] = fInner[k] <= 0 ? RIM : plateOn && fMap[k] <= 0 ? PLATE : LAND;
    }
  }
  const fields: Field[] = rimW > 0 ? [fOutline, fInner] : [fOutline];
  if (plateOn) fields.push(fMap);
  // applies a rasterised feature to the cells that can host it, and silences it elsewhere
  const apply = (f: Field, hosts: number[], to: number) => {
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const c = j * N + i;
        const k = pad(i, j);
        if (!hosts.includes(cat[c])) f[k] = -0.5;
        else if (f[k] > 0) cat[c] = to;
      }
    }
    return f;
  };
  let fText: Field | null = null;
  let fWater: Field | null = null;
  let fStreet: Field | null = null;
  if (p.textMode !== 'none') fText = apply(rasterText(p, N, cell, cat), [plateOn ? PLATE : RIM], TEXT);
  if (data?.vec) {
    if (p.water) fWater = apply(rasterWater(data.vec, data.box, N, cell, p.streetW), [LAND], WATER);
    if (p.streets) {
      const f = rasterStreets(data.vec, data.box, N, cell, streetLevelOf(p, data.box.span), p.streetW);
      fStreet = apply(f, [LAND, WATER], STREET);
    }
  }
  for (const f of [fText, fStreet, fWater]) if (f) fields.push(f);
  const { vx, vy } = smoothVertices(N, cell, fields);

  // ---- 2. terrain, normalised to 0..1 at every grid vertex ------------------
  const V = N + 1;
  let t: Float32Array = new Float32Array(V * V);
  let eMin = 0;
  let eMax = 0;
  let exaggeration = 0;
  if (data?.elev) {
    const { box, elev } = data;
    for (let j = 0; j < V; j++) {
      const wy = box.y0 + (1 - j / N) * box.size;
      for (let i = 0; i < V; i++) {
        t[j * V + i] = Math.max(0, sampleElevation(elev, box.x0 + (i / N) * box.size, wy));
      }
    }
    t = boxBlur(t, V, p.smooth / cell / 2);
    eMin = Infinity;
    eMax = -Infinity;
    for (let j = 0; j < V; j++) {
      const y = j * cell - half;
      if (plateOn && y < plateTop) continue;
      for (let i = 0; i < V; i++) {
        if (sdf(p.shape, size, p.corner, i * cell - half, y) > -rimW) continue;
        const e = t[j * V + i];
        if (e < eMin) eMin = e;
        if (e > eMax) eMax = e;
      }
    }
    if (!Number.isFinite(eMin)) eMin = eMax = 0;
    const mmPerM = size / box.span;
    const minRange = p.relief / (MAX_EXAGGERATION * mmPerM);
    const range = Math.max(eMax - eMin, minRange, 1e-6);
    exaggeration = p.relief / (range * mmPerM);
    for (let k = 0; k < t.length; k++) t[k] = Math.min(1, Math.max(0, (t[k] - eMin) / range));
  }

  // ---- 3. top surface height at the four corners of every cell --------------
  const topZ = p.baseT + p.relief + Math.max(0, p.streetH);
  const rimZ = topZ + p.rimH;
  const textZ = (plateOn ? topZ : rimZ) + p.textH;
  const K = Math.round(p.terraces);
  const top = new Float32Array(N * N * 4);
  let height = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const c = j * N + i;
      const k = cat[c];
      if (k === OUT) continue;
      const o = c * 4;
      if (k === RIM || k === PLATE || k === TEXT) {
        const z = k === RIM ? rimZ : k === PLATE ? topZ : textZ;
        top[o] = top[o + 1] = top[o + 2] = top[o + 3] = z;
      } else {
        const off = k === WATER ? -p.waterDepth : k === STREET ? p.streetH : 0;
        const t0 = t[j * V + i];
        const t1 = t[j * V + i + 1];
        const t2 = t[(j + 1) * V + i + 1];
        const t3 = t[(j + 1) * V + i];
        if (K > 1) {
          const lvl = Math.min(K - 1, Math.floor(((t0 + t1 + t2 + t3) / 4) * K));
          top[o] = top[o + 1] = top[o + 2] = top[o + 3] = p.baseT + (lvl / (K - 1)) * p.relief + off;
        } else {
          top[o] = p.baseT + t0 * p.relief + off;
          top[o + 1] = p.baseT + t1 * p.relief + off;
          top[o + 2] = p.baseT + t2 * p.relief + off;
          top[o + 3] = p.baseT + t3 * p.relief + off;
        }
      }
      if (top[o] > height) height = top[o];
    }
  }

  // ---- 4. split into one body per colour ------------------------------------
  const clampSlot = (s: number) => (single ? 0 : Math.min(p.colorCount - 1, Math.max(0, Math.round(s))));
  const slotOfCat = [0, clampSlot(p.sLand), clampSlot(p.sWater), clampSlot(p.sStreets), clampSlot(p.sFrame), clampSlot(p.sFrame), clampSlot(p.sText)];
  const bulk = slotOfCat[LAND];
  const used = new Set<number>();
  const all = new Uint8Array(N * N);
  for (let c = 0; c < cat.length; c++) {
    if (cat[c] === OUT) continue;
    all[c] = 1;
    used.add(slotOfCat[cat[c]]);
  }

  const bodies: Body[] = [];
  const inlays = [...used].filter((s) => s !== bulk).sort();

  // On a thin base, sunk water or streets could otherwise reach the underside:
  // keep one layer everywhere, and under an inlay a floor plus one layer of colour.
  const floor = Math.min(MIN_FLOOR, p.baseT);
  for (let c = 0; c < cat.length; c++) {
    if (cat[c] === OUT) continue;
    const lo = slotOfCat[cat[c]] === bulk ? MIN_SKIN : floor + MIN_SKIN;
    const o = c * 4;
    for (let q = 0; q < 4; q++) if (top[o + q] < lo) top[o + q] = lo;
  }
  if (inlays.length === 0) {
    bodies.push({ slot: bulk, positions: meshColumns(N, vx, vy, all, top, null) });
  } else {
    // the bulk body is lowered under every other colour, which sits in the pocket as an inlay
    const cut = new Float32Array(top.length);
    const bulkTop = new Float32Array(top);
    for (let c = 0; c < cat.length; c++) {
      if (cat[c] === OUT) continue;
      const o = c * 4;
      for (let q = 0; q < 4; q++) cut[o + q] = Math.max(top[o + q] - p.inlay, floor);
      if (slotOfCat[cat[c]] !== bulk) for (let q = 0; q < 4; q++) bulkTop[o + q] = cut[o + q];
    }
    bodies.push({ slot: bulk, positions: meshColumns(N, vx, vy, all, bulkTop, null) });
    for (const s of inlays) {
      const active = new Uint8Array(N * N);
      for (let c = 0; c < cat.length; c++) if (cat[c] !== OUT && slotOfCat[cat[c]] === s) active[c] = 1;
      bodies.push({ slot: s, positions: meshColumns(N, vx, vy, active, top, cut) });
    }
  }
  bodies.sort((a, b) => a.slot - b.slot);

  return {
    bodies,
    info: {
      elevMin: eMin,
      elevMax: eMax,
      exaggeration,
      height,
      triangles: bodies.reduce((n, b) => n + b.positions.length / 9, 0),
      hasTerrain: !!data?.elev,
    },
  };
}
