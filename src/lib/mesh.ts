/**
 * Turns a "column field" into a closed triangle mesh.
 *
 * The coaster is a grid of N×N square cells. Each active cell is a vertical
 * column with its own top and bottom height at each of its four corners, so
 * neighbouring columns may meet smoothly (terrain) or with a step (rim, text,
 * streets). Wherever two columns disagree, the exposed part of the side is
 * closed with a wall, which keeps every body watertight.
 */

class TriWriter {
  buf = new Float32Array(1 << 18);
  n = 0;

  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) {
    if (this.n + 9 > this.buf.length) {
      const nb = new Float32Array(this.buf.length * 2);
      nb.set(this.buf);
      this.buf = nb;
    }
    const b = this.buf;
    let n = this.n;
    b[n++] = ax;
    b[n++] = ay;
    b[n++] = az;
    b[n++] = bx;
    b[n++] = by;
    b[n++] = bz;
    b[n++] = cx;
    b[n++] = cy;
    b[n++] = cz;
    this.n = n;
  }

  done(): Float32Array {
    return this.buf.slice(0, this.n);
  }
}

const EPS = 1e-5;
// corner k of a cell: 0 = (i, j), 1 = (i+1, j), 2 = (i+1, j+1), 3 = (i, j+1)
const CX = [0, 1, 1, 0];
const CY = [0, 0, 1, 1];
// edge e runs from corner e to corner e+1 (counter-clockwise); its neighbour is at (i+DI, j+DJ)
const DI = [0, 1, 0, -1];
const DJ = [-1, 0, 1, 0];
// the neighbour's corner indices that coincide with this edge's start / end
const NP = [3, 0, 1, 2];
const NQ = [2, 3, 0, 1];

/**
 * @param vx,vy   (N+1)*(N+1) grid vertex positions in mm. They need not lie on a
 *                regular grid: outlines are smoothed by nudging vertices.
 * @param active  N*N flags, row-major with j (north) as the row
 * @param top     N*N*4 corner heights
 * @param bot     N*N*4 corner heights, or null for a flat bottom at z = 0
 * @returns triangle soup, 9 floats per triangle, in mm
 */
export function meshColumns(
  N: number,
  vx: Float32Array,
  vy: Float32Array,
  active: Uint8Array,
  top: Float32Array,
  bot: Float32Array | null,
): Float32Array {
  const w = new TriWriter();
  const V = N + 1;

  // Heights (of any column touching grid vertex (vi, vj)) that fall strictly
  // inside lo..hi. A wall must have a vertex at each of them, otherwise it would
  // meet the neighbouring walls in a T-junction where three levels share a corner.
  const VC = [2, 3, 0, 1];
  const VI = [-1, 0, 0, -1];
  const VJ = [-1, -1, 0, 0];
  const chain = (vi: number, vj: number, lo: number, hi: number, out: number[]) => {
    out.length = 0;
    out.push(lo);
    if (hi - lo <= EPS) return;
    for (let k = 0; k < 4; k++) {
      const ci = vi + VI[k];
      const cj = vj + VJ[k];
      if (ci < 0 || cj < 0 || ci >= N || cj >= N || !active[cj * N + ci]) continue;
      const o = (cj * N + ci) * 4 + VC[k];
      for (let pass = 0; pass < (bot ? 2 : 1); pass++) {
        const h = pass ? bot![o] : top[o];
        if (h <= lo + EPS || h >= hi - EPS) continue;
        let dup = false;
        for (let m = 1; m < out.length; m++) if (Math.abs(out[m] - h) <= EPS) dup = true;
        if (!dup) out.push(h);
      }
    }
    if (out.length > 2) out.sort((a, b) => a - b);
    out.push(hi);
  };
  const L: number[] = [];
  const R: number[] = [];

  // vertical quad along p→q (grid vertices) whose outward normal is (q − p) × up
  const wall = (pi: number, pj: number, qi: number, qj: number, loP: number, loQ: number, hiP: number, hiQ: number) => {
    if (hiP - loP <= EPS && hiQ - loQ <= EPS) return;
    chain(pi, pj, loP, hiP, L);
    chain(qi, qj, loQ, hiQ, R);
    const px = vx[pj * V + pi];
    const py = vy[pj * V + pi];
    const qx = vx[qj * V + qi];
    const qy = vy[qj * V + qi];
    let l = 0;
    let r = 0;
    while (l < L.length - 1 || r < R.length - 1) {
      if (r < R.length - 1 && (l === L.length - 1 || R[r + 1] <= L[l + 1])) {
        w.tri(px, py, L[l], qx, qy, R[r], qx, qy, R[r + 1]);
        r++;
      } else {
        w.tri(px, py, L[l], qx, qy, R[r], px, py, L[l + 1]);
        l++;
      }
    }
  };

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const c = j * N + i;
      if (!active[c]) continue;
      const o = c * 4;
      const a = j * V + i;
      const b = a + 1;
      const d = a + V;
      const e2 = d + 1;
      w.tri(vx[a], vy[a], top[o], vx[b], vy[b], top[o + 1], vx[e2], vy[e2], top[o + 2]);
      w.tri(vx[a], vy[a], top[o], vx[e2], vy[e2], top[o + 2], vx[d], vy[d], top[o + 3]);
      if (bot) {
        w.tri(vx[a], vy[a], bot[o], vx[e2], vy[e2], bot[o + 2], vx[b], vy[b], bot[o + 1]);
        w.tri(vx[a], vy[a], bot[o], vx[d], vy[d], bot[o + 3], vx[e2], vy[e2], bot[o + 2]);
      }
      for (let e = 0; e < 4; e++) {
        const p = e;
        const q = (e + 1) & 3;
        const px = i + CX[p];
        const py = j + CY[p];
        const qx = i + CX[q];
        const qy = j + CY[q];
        const taP = top[o + p];
        const taQ = top[o + q];
        const baP = bot ? bot[o + p] : 0;
        const baQ = bot ? bot[o + q] : 0;
        const ni = i + DI[e];
        const nj = j + DJ[e];
        let no = -1;
        if (ni >= 0 && nj >= 0 && ni < N && nj < N && active[nj * N + ni]) no = (nj * N + ni) * 4;
        if (no < 0) {
          wall(px, py, qx, qy, baP, baQ, taP, taQ);
          continue;
        }
        const tbP = top[no + NP[e]];
        const tbQ = top[no + NQ[e]];
        const bbP = bot ? bot[no + NP[e]] : 0;
        const bbQ = bot ? bot[no + NQ[e]] : 0;
        const overlap = (taP > bbP + EPS && tbP > baP + EPS) || (taQ > bbQ + EPS && tbQ > baQ + EPS);
        if (!overlap) {
          wall(px, py, qx, qy, baP, baQ, taP, taQ);
          continue;
        }
        // part of this column's side that rises above the neighbour …
        wall(px, py, qx, qy, Math.min(tbP, taP), Math.min(tbQ, taQ), taP, taQ);
        // … and the part that hangs below it
        if (bot) wall(px, py, qx, qy, baP, baQ, Math.max(bbP, baP), Math.max(bbQ, baQ));
      }
    }
  }

  if (!bot) flatBottom(w, N, vx, vy, active);
  return w.done();
}

/**
 * Flat underside at z = 0. Instead of two triangles per cell, each row is one
 * strip whose vertices are only those the side walls (and neighbouring strips)
 * actually use — far fewer triangles, still without T-junctions.
 */
function flatBottom(w: TriWriter, N: number, vx: Float32Array, vy: Float32Array, active: Uint8Array) {
  const V = N + 1;
  const req = new Uint8Array(V * V);
  const at = (i: number, j: number) => (i >= 0 && j >= 0 && i < N && j < N ? active[j * N + i] : 0);
  for (let y = 0; y <= N; y++) {
    for (let x = 0; x <= N; x++) {
      const bl = at(x - 1, y - 1);
      const br = at(x, y - 1);
      const al = at(x - 1, y);
      const ar = at(x, y);
      if (bl !== al || br !== ar || bl !== br || al !== ar) req[y * V + x] = 1;
    }
  }
  const B: number[] = [];
  const T: number[] = [];
  for (let j = 0; j < N; j++) {
    let i = 0;
    while (i < N) {
      if (!active[j * N + i]) {
        i++;
        continue;
      }
      const a = i;
      while (i < N && active[j * N + i]) i++;
      const b = i;
      B.length = 0;
      T.length = 0;
      for (let x = a; x <= b; x++) {
        if (req[j * V + x]) B.push(x);
        if (req[(j + 1) * V + x]) T.push(x);
      }
      const r0 = j * V;
      const r1 = r0 + V;
      let bi = 0;
      let ti = 0;
      while (bi < B.length - 1 || ti < T.length - 1) {
        const pb = r0 + B[bi];
        const pt = r1 + T[ti];
        if (bi < B.length - 1 && (ti === T.length - 1 || B[bi + 1] <= T[ti + 1])) {
          const n = r0 + B[bi + 1];
          w.tri(vx[pb], vy[pb], 0, vx[pt], vy[pt], 0, vx[n], vy[n], 0);
          bi++;
        } else {
          const n = r1 + T[ti + 1];
          w.tri(vx[pb], vy[pb], 0, vx[pt], vy[pt], 0, vx[n], vy[n], 0);
          ti++;
        }
      }
    }
  }
}
