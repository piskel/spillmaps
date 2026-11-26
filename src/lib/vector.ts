import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { WorldBox } from './geo';

/** Geometry is stored as flat [x0, y0, x1, y1, …] arrays in world coordinates. */
export interface Line {
  cls: string;
  pts: Float64Array;
}
export interface Poly {
  cls: string;
  rings: Float64Array[];
}
export interface VectorData {
  roads: Line[];
  waterways: Line[];
  water: Poly[];
}

const TILEJSON = 'https://tiles.openfreemap.org/planet';
const MAX_ZOOM = 14;

let template: Promise<string> | null = null;
function tileTemplate(): Promise<string> {
  if (!template) {
    template = fetch(TILEJSON)
      .then((r) => {
        if (!r.ok) throw new Error(`tilejson ${r.status}`);
        return r.json();
      })
      .then((j) => j.tiles[0] as string);
    template.catch(() => (template = null));
  }
  return template;
}

const cache = new Map<string, Promise<VectorData>>();

type Visit = (cls: string, type: number, geom: Float64Array[], props: Record<string, unknown>) => void;

async function fetchTile(z: number, x: number, y: number): Promise<VectorData> {
  const url = (await tileTemplate()).replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`);
  const res = await fetch(url);
  const out: VectorData = { roads: [], waterways: [], water: [] };
  if (res.status === 204 || res.status === 404) return out;
  if (!res.ok) throw new Error(`vector tile ${res.status}`);
  const tile = new VectorTile(new PbfReader(await res.arrayBuffer()));
  const n = 1 << z;

  const read = (name: string, each: Visit) => {
    const layer = tile.layers[name];
    if (!layer) return;
    const k = 1 / (layer.extent * n);
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      const geom = f.loadGeometry().map((ring) => {
        const a = new Float64Array(ring.length * 2);
        for (let j = 0; j < ring.length; j++) {
          a[j * 2] = x / n + ring[j].x * k;
          a[j * 2 + 1] = y / n + ring[j].y * k;
        }
        return a;
      });
      each(String(f.properties.class ?? ''), f.type, geom, f.properties);
    }
  };

  read('transportation', (cls, type, geom, props) => {
    if (type !== 2 || props.brunnel === 'tunnel') return;
    for (const pts of geom) out.roads.push({ cls, pts });
  });
  read('waterway', (cls, type, geom, props) => {
    if (type !== 2 || props.brunnel === 'tunnel') return;
    for (const pts of geom) out.waterways.push({ cls, pts });
  });
  read('water', (cls, type, geom) => {
    if (type === 3) out.water.push({ cls, rings: geom });
  });
  return out;
}

function loadTile(z: number, x: number, y: number): Promise<VectorData> {
  const key = `${z}/${x}/${y}`;
  let p = cache.get(key);
  if (!p) {
    p = fetchTile(z, x, y);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
    if (cache.size > 80) cache.delete(cache.keys().next().value!);
  }
  return p;
}

/** Streets and water covering the box, from OpenFreeMap (OpenMapTiles schema). */
export async function loadVector(box: WorldBox): Promise<VectorData> {
  const z = Math.max(0, Math.min(MAX_ZOOM, Math.floor(Math.log2(1 / box.size)) + 1));
  const n = 1 << z;
  const clamp = (v: number) => Math.max(0, Math.min(n - 1, v));
  const tx0 = clamp(Math.floor(box.x0 * n));
  const tx1 = clamp(Math.floor((box.x0 + box.size) * n));
  const ty0 = clamp(Math.floor(box.y0 * n));
  const ty1 = clamp(Math.floor((box.y0 + box.size) * n));
  const jobs: Promise<VectorData>[] = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push(loadTile(z, tx, ty));
  const tiles = await Promise.all(jobs);
  return {
    roads: tiles.flatMap((t) => t.roads),
    waterways: tiles.flatMap((t) => t.waterways),
    water: tiles.flatMap((t) => t.water),
  };
}
