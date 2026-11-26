import { strToU8, zipSync } from 'fflate';
import type { Body } from './model';

interface Indexed {
  vertices: number[]; // x, y, z
  triangles: Uint32Array;
}

/** Merges coincident vertices so slicers see a properly connected (manifold) mesh. */
function weld(soup: Float32Array): Indexed {
  const map = new Map<number, number>();
  const vertices: number[] = [];
  const triangles = new Uint32Array(soup.length / 3);
  for (let i = 0, v = 0; i < soup.length; i += 3, v++) {
    const x = soup[i];
    const y = soup[i + 1];
    const z = soup[i + 2];
    // 16 + 16 + 15 bits: 5 µm in x/y, 1 µm in z
    const key = (Math.round((x + 100) * 200) * 65536 + Math.round((y + 100) * 200)) * 32768 + Math.round(z * 1000);
    let id = map.get(key);
    if (id === undefined) {
      id = vertices.length / 3;
      vertices.push(x, y, z);
      map.set(key, id);
    }
    triangles[v] = id;
  }
  return { vertices, triangles };
}

const num = (v: number) => String(Math.round(v * 10000) / 10000);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * 3MF with one mesh per colour, grouped as components of a single object so a
 * slicer loads the coaster as one object made of several parts.
 */
export function build3mf(bodies: Body[], palette: string[], title: string): Blob {
  const parts: string[] = [];
  parts.push(
    '<?xml version="1.0" encoding="UTF-8"?>\n',
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n',
    ` <metadata name="Title">${esc(title)}</metadata>\n`,
    ' <metadata name="Application">Spillmaps</metadata>\n',
    ' <resources>\n',
    '  <basematerials id="1">\n',
  );
  bodies.forEach((b) => {
    const hex = (palette[b.slot] ?? '#888888').toUpperCase();
    parts.push(`   <base name="Colour ${b.slot + 1}" displaycolor="${hex}FF"/>\n`);
  });
  parts.push('  </basematerials>\n');

  bodies.forEach((b, bi) => {
    const { vertices, triangles } = weld(b.positions);
    const name = `Colour ${b.slot + 1} ${(palette[b.slot] ?? '').toUpperCase()}`;
    parts.push(`  <object id="${bi + 2}" type="model" name="${esc(name)}" pid="1" pindex="${bi}">\n   <mesh>\n    <vertices>\n`);
    let chunk: string[] = [];
    for (let i = 0; i < vertices.length; i += 3) {
      chunk.push(`<vertex x="${num(vertices[i])}" y="${num(vertices[i + 1])}" z="${num(vertices[i + 2])}"/>`);
      if (chunk.length === 20000) {
        parts.push(chunk.join('\n') + '\n');
        chunk = [];
      }
    }
    parts.push(chunk.join('\n'), '\n    </vertices>\n    <triangles>\n');
    chunk = [];
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i];
      const c = triangles[i + 1];
      const d = triangles[i + 2];
      if (a === c || c === d || a === d) continue;
      chunk.push(`<triangle v1="${a}" v2="${c}" v3="${d}"/>`);
      if (chunk.length === 20000) {
        parts.push(chunk.join('\n') + '\n');
        chunk = [];
      }
    }
    parts.push(chunk.join('\n'), '\n    </triangles>\n   </mesh>\n  </object>\n');
  });

  const groupId = bodies.length + 2;
  parts.push(`  <object id="${groupId}" type="model" name="${esc(title)}">\n   <components>\n`);
  bodies.forEach((_, bi) => parts.push(`    <component objectid="${bi + 2}"/>\n`));
  parts.push('   </components>\n  </object>\n </resources>\n', ` <build>\n  <item objectid="${groupId}"/>\n </build>\n</model>\n`);

  const enc = new TextEncoder();
  const encoded = parts.map((s) => enc.encode(s));
  const model = new Uint8Array(encoded.reduce((n, a) => n + a.length, 0));
  let off = 0;
  for (const a of encoded) {
    model.set(a, off);
    off += a.length;
  }

  const zip = zipSync(
    {
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
      ),
      '_rels/.rels': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
      ),
      '3D/3dmodel.model': model,
    },
    { level: 6 },
  );
  return new Blob([zip as BlobPart], { type: 'model/3mf' });
}

/** Binary STL of all bodies together. */
export function buildStl(bodies: Body[]): Blob {
  const count = bodies.reduce((n, b) => n + b.positions.length / 9, 0);
  const buf = new ArrayBuffer(84 + count * 50);
  const dv = new DataView(buf);
  new Uint8Array(buf).set(strToU8('Spillmaps coaster'), 0);
  dv.setUint32(80, count, true);
  let o = 84;
  for (const b of bodies) {
    const p = b.positions;
    for (let i = 0; i < p.length; i += 9) {
      const ux = p[i + 3] - p[i];
      const uy = p[i + 4] - p[i + 1];
      const uz = p[i + 5] - p[i + 2];
      const vx = p[i + 6] - p[i];
      const vy = p[i + 7] - p[i + 1];
      const vz = p[i + 8] - p[i + 2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      dv.setFloat32(o, nx, true);
      dv.setFloat32(o + 4, ny, true);
      dv.setFloat32(o + 8, nz, true);
      for (let k = 0; k < 9; k++) dv.setFloat32(o + 12 + k * 4, p[i + k], true);
      o += 50;
    }
  }
  return new Blob([buf], { type: 'model/stl' });
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Counts edges that are not shared by exactly two triangles (0 = watertight).
 * Used as a self-check on the generated geometry.
 */
export function openEdges(soup: Float32Array): number {
  const { triangles } = weld(soup);
  const edges = new Map<number, number>();
  for (let i = 0; i < triangles.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[i + k];
      const b = triangles[i + ((k + 1) % 3)];
      if (a === b) continue;
      // directed edges: a→b must be cancelled by exactly one b→a
      const fwd = a * 4194304 + b;
      const rev = b * 4194304 + a;
      const r = edges.get(rev);
      if (r) {
        if (r === 1) edges.delete(rev);
        else edges.set(rev, r - 1);
      } else {
        edges.set(fwd, (edges.get(fwd) ?? 0) + 1);
      }
    }
  }
  let n = 0;
  for (const v of edges.values()) n += v;
  return n;
}
