import { useEffect, useRef, useState } from 'react';

export interface Place {
  name: string;
  detail: string;
  lat: number;
  lon: number;
  /** suggested ground width in metres, when the place has a known extent */
  span?: number;
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string;
    city?: string;
    state?: string;
    country?: string;
    street?: string;
    osm_value?: string;
    extent?: [number, number, number, number];
  };
}

async function search(q: string, signal: AbortSignal): Promise<Place[]> {
  const res = await fetch(`https://photon.komoot.io/api/?limit=6&q=${encodeURIComponent(q)}`, { signal });
  if (!res.ok) throw new Error(`search ${res.status}`);
  const json = (await res.json()) as { features: PhotonFeature[] };
  const places = json.features.map((f) => {
    const [lon, lat] = f.geometry.coordinates;
    const pr = f.properties;
    const name = pr.name ?? pr.street ?? pr.city ?? 'Unnamed place';
    const kind = pr.osm_value?.replace(/_/g, ' ');
    const detail = [kind, pr.city !== name ? pr.city : null, pr.state !== name ? pr.state : null, pr.country]
      .filter(Boolean)
      .join(' · ');
    let span: number | undefined;
    if (pr.extent) {
      const [w, n, e, s] = pr.extent;
      const width = Math.abs(e - w) * 111320 * Math.cos((lat * Math.PI) / 180);
      const height = Math.abs(n - s) * 110540;
      span = Math.min(60000, Math.max(1500, Math.max(width, height) * 0.9));
    }
    return { name, detail, lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)), span };
  });
  // the geocoder often returns the same place several times (node, boundary, …)
  const seen = new Set<string>();
  return places.filter((p) => {
    const key = `${p.name}|${p.detail}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function Search({ onPick }: { onPick: (p: Place) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState(false);
  const skip = useRef(false);

  useEffect(() => {
    if (skip.current) {
      skip.current = false;
      return;
    }
    const text = q.trim();
    if (text.length < 2) {
      setResults([]);
      setOpen(false);
      return;
    }
    const ac = new AbortController();
    const timer = setTimeout(() => {
      search(text, ac.signal)
        .then((r) => {
          setResults(r);
          setActive(0);
          setOpen(true);
          setFailed(false);
        })
        .catch((e) => {
          if (e.name !== 'AbortError') {
            setFailed(true);
            setOpen(true);
            setResults([]);
          }
        });
    }, 280);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [q]);

  const pick = (p: Place) => {
    skip.current = true;
    setQ(p.name);
    setOpen(false);
    onPick(p);
  };

  return (
    <div className="search">
      <input
        type="search"
        placeholder="Search a city, mountain, lake…"
        value={q}
        aria-label="Search a place"
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => results.length > 0 && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive((a) => Math.min(results.length - 1, a + 1));
          else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1));
          else if (e.key === 'Enter' && results[active]) pick(results[active]);
          else if (e.key === 'Escape') setOpen(false);
          else return;
          e.preventDefault();
        }}
      />
      {open && (
        <ul className="search-results">
          {failed && <li className="muted">Search is unavailable right now</li>}
          {!failed && results.length === 0 && <li className="muted">No places found</li>}
          {results.map((r, i) => (
            <li key={i} className={i === active ? 'on' : ''} onMouseDown={() => pick(r)} onMouseEnter={() => setActive(i)}>
              <b>{r.name}</b>
              <span>{r.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
