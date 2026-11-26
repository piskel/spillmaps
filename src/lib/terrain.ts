import type { WorldBox } from './geo';

/** Elevation mosaic (metres) assembled from 256px Terrarium tiles. */
export interface ElevationGrid {
  data: Float32Array;
  w: number;
  h: number;
  /** pixels per world unit */
  scale: number;
  /** world-pixel coordinates of the mosaic's top-left corner */
  px0: number;
  py0: number;
}

const TILE = 256;
const MAX_ZOOM = 14;
const URL_TMPL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

const cache = new Map<string, Promise<Float32Array>>();

async function decodeTile(url: string): Promise<Float32Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`elevation tile ${res.status}`);
  const bmp = await createImageBitmap(await res.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const cv = document.createElement('canvas');
  cv.width = TILE;
  cv.height = TILE;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const px = ctx.getImageData(0, 0, TILE, TILE).data;
  const out = new Float32Array(TILE * TILE);
  for (let i = 0, k = 0; i < out.length; i++, k += 4) {
    out[i] = px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768;
  }
  return out;
}

function loadTile(z: number, x: number, y: number): Promise<Float32Array> {
  const n = 1 << z;
  const key = `${z}/${((x % n) + n) % n}/${y}`;
  let p = cache.get(key);
  if (!p) {
    const url = URL_TMPL.replace('{z}/{x}/{y}', key);
    p = decodeTile(url);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
    if (cache.size > 160) cache.delete(cache.keys().next().value!);
  }
  return p;
}

export async function loadElevation(box: WorldBox): Promise<ElevationGrid> {
  // aim for roughly 360–720 source pixels across the coaster
  const z = Math.max(0, Math.min(MAX_ZOOM, Math.round(Math.log2(2 / box.size))));
  const n = 1 << z;
  const pad = box.size * 0.02;
  const tx0 = Math.floor((box.x0 - pad) * n);
  const tx1 = Math.floor((box.x0 + box.size + pad) * n);
  const ty0 = Math.max(0, Math.floor((box.y0 - pad) * n));
  const ty1 = Math.min(n - 1, Math.floor((box.y0 + box.size + pad) * n));
  const cols = tx1 - tx0 + 1;
  const rows = ty1 - ty0 + 1;
  const w = cols * TILE;
  const h = rows * TILE;
  const data = new Float32Array(w * h);
  const jobs: Promise<void>[] = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      jobs.push(
        loadTile(z, tx, ty).then((tile) => {
          const ox = (tx - tx0) * TILE;
          const oy = (ty - ty0) * TILE;
          for (let r = 0; r < TILE; r++) {
            data.set(tile.subarray(r * TILE, (r + 1) * TILE), (oy + r) * w + ox);
          }
        }),
      );
    }
  }
  await Promise.all(jobs);
  return { data, w, h, scale: n * TILE, px0: tx0 * TILE, py0: ty0 * TILE };
}

/** Bilinear elevation lookup at a world coordinate. */
export function sampleElevation(g: ElevationGrid, wx: number, wy: number): number {
  let x = wx * g.scale - g.px0 - 0.5;
  let y = wy * g.scale - g.py0 - 0.5;
  x = Math.max(0, Math.min(g.w - 1.001, x));
  y = Math.max(0, Math.min(g.h - 1.001, y));
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const i = yi * g.w + xi;
  const d = g.data;
  return (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + g.w] * (1 - fx) + d[i + g.w + 1] * fx) * fy;
}
