export const EARTH_CIRC = 40075016.686;

/** Square area in normalised Web-Mercator "world" coordinates (0..1, y down). */
export interface WorldBox {
  x0: number;
  y0: number;
  size: number;
  lat: number;
  lon: number;
  span: number;
}

export const lonToX = (lon: number) => (lon + 180) / 360;

export function latToY(lat: number): number {
  const s = Math.sin((lat * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}

export function worldBox(lat: number, lon: number, span: number): WorldBox {
  const size = span / (EARTH_CIRC * Math.cos((lat * Math.PI) / 180));
  return { x0: lonToX(lon) - size / 2, y0: latToY(lat) - size / 2, size, lat, lon, span };
}
