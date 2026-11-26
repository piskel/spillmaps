import type { Shape } from '../types';

const S3 = Math.sqrt(3) / 2;

/** Half of the shape's vertical extent (the hexagon is flat-topped, so it is shorter than wide). */
export function halfHeight(shape: Shape, size: number): number {
  return shape === 'hexagon' ? (size / 2) * S3 : size / 2;
}

/** Signed distance (mm) to the coaster outline, negative inside. Origin at the centre. */
export function sdf(shape: Shape, size: number, corner: number, x: number, y: number): number {
  const R = size / 2;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (shape === 'circle') return Math.hypot(x, y) - R;
  if (shape === 'hexagon') return Math.max(ay, ax * S3 + ay * 0.5) - R * S3;
  const rc = Math.min(corner, R);
  const qx = ax - (R - rc);
  const qy = ay - (R - rc);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rc;
}

/** SVG path of the outline shrunk by `inset` mm (y axis pointing down, centre origin). */
export function shapePath(shape: Shape, size: number, corner: number, inset = 0): string {
  const R = size / 2;
  if (shape === 'circle') {
    const r = Math.max(R - inset, 0.01);
    return `M${r} 0A${r} ${r} 0 1 0 ${-r} 0A${r} ${r} 0 1 0 ${r} 0Z`;
  }
  if (shape === 'hexagon') {
    const rc = Math.max(R * S3 - inset, 0.01) / S3;
    const pts = [0, 1, 2, 3, 4, 5].map((k) => {
      const a = (k * Math.PI) / 3;
      return `${(rc * Math.cos(a)).toFixed(3)} ${(rc * Math.sin(a)).toFixed(3)}`;
    });
    return `M${pts.join('L')}Z`;
  }
  const h = Math.max(R - inset, 0.01);
  const r = Math.max(Math.min(corner, R) - inset, 0);
  const s = h - r;
  if (r === 0) return `M${-h} ${-h}H${h}V${h}H${-h}Z`;
  return `M${-s} ${-h}H${s}A${r} ${r} 0 0 1 ${h} ${-s}V${s}A${r} ${r} 0 0 1 ${s} ${h}H${-s}A${r} ${r} 0 0 1 ${-h} ${s}V${-s}A${r} ${r} 0 0 1 ${-s} ${-h}Z`;
}
