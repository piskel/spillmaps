import { Map as MapLibre, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState } from 'react';
import { EARTH_CIRC } from '../lib/geo';
import { halfHeight, shapePath } from '../lib/shape';
import type { Params } from '../types';

setWorkerUrl(workerUrl);

const STYLE = 'https://tiles.openfreemap.org/styles/positron';
const FRAME_RATIO = 0.76;

const metresPerPixel = (lat: number, zoom: number) =>
  (EARTH_CIRC * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
const zoomFor = (lat: number, span: number, framePx: number) =>
  Math.log2((EARTH_CIRC * Math.cos((lat * Math.PI) / 180) * framePx) / (512 * span));

interface Props {
  params: Params;
  onMove: (lat: number, lon: number, span: number) => void;
}

/**
 * The map moves under a fixed coaster-shaped frame: whatever is inside the
 * frame is what ends up on the coaster.
 */
export function MapPicker({ params, onMove }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const frameRef = useRef(0);
  const applying = useRef(false);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const [frame, setFrame] = useState(0);
  const { lat, lon, span } = params;

  useEffect(() => {
    const el = host.current!;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const f = Math.round(Math.min(r.width, r.height) * FRAME_RATIO);
      if (f > 0 && f !== frameRef.current) {
        frameRef.current = f;
        setFrame(f);
      }
    };
    measure();
    const map = new MapLibre({
      container: el,
      style: STYLE,
      center: [lon, lat],
      zoom: zoomFor(lat, span, frameRef.current || 400),
      dragRotate: false,
      pitchWithRotate: false,
      attributionControl: { compact: true },
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    mapRef.current = map;
    map.on('error', (e) => console.warn('map:', e.error?.message ?? e));

    // only moves made by the user change the location; programmatic ones just follow it
    map.on('moveend', () => {
      if (!frameRef.current || applying.current) return;
      const c = map.getCenter();
      onMoveRef.current(c.lat, c.lng, frameRef.current * metresPerPixel(c.lat, map.getZoom()));
    });

    const ro = new ResizeObserver(() => {
      measure();
      applying.current = true;
      map.resize();
      applying.current = false;
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // the map is created once; later changes are applied by the effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep the map in sync with the parameters (search, typed coordinates, URL, resize)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !frame) return;
    const zoom = zoomFor(lat, span, frame);
    const c = map.getCenter();
    if (Math.abs(c.lat - lat) < 2e-6 && Math.abs(c.lng - lon) < 2e-6 && Math.abs(map.getZoom() - zoom) < 2e-3) return;
    applying.current = true;
    map.jumpTo({ center: [lon, lat], zoom });
    applying.current = false;
  }, [lat, lon, span, frame]);

  const { shape, size, corner, rimW, textMode, plateH } = params;
  const s = 4000; // big enough to dim the whole panel around the frame
  const outline = shapePath(shape, size, corner);
  const plateY = halfHeight(shape, size) - rimW - plateH;

  return (
    <div className="map-picker">
      <div ref={host} className="map-host" />
      {frame > 0 && (
        <svg
          className="map-frame"
          width={frame}
          height={frame}
          viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
          overflow="visible"
        >
          <defs>
            <clipPath id="frame-clip">
              <path d={outline} />
            </clipPath>
          </defs>
          <path d={`M${-s} ${-s}H${s}V${s}H${-s}Z ${outline}`} fillRule="evenodd" className="map-dim" />
          {rimW > 0 && <path d={shapePath(shape, size, corner, rimW)} className="map-guide" />}
          {textMode === 'plate' && (
            <g clipPath="url(#frame-clip)">
              <rect x={-size} y={plateY} width={size * 2} height={size} className="map-plate" />
              <line x1={-size} x2={size} y1={plateY} y2={plateY} className="map-guide" />
            </g>
          )}
          <path d={outline} className="map-outline" />
        </svg>
      )}
      <div className="panel-tag">Drag and zoom the map to frame your coaster</div>
    </div>
  );
}
