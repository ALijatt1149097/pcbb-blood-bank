// The street map of one appeal, drawn with Leaflet on pictures ("tiles")
// from OpenStreetMap. It only draws what it is given: who may see whom is
// decided by the server.
//
// This file is loaded only when someone asks for the map, so that the map
// library is not sent to every visitor.
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './live.css';
import { TILE_URL, type Point } from '../../lib/live';
import type { MapPin } from './pins';

/** A pin as a small piece of page. The label is set as text, never as HTML. */
function pinElement(pin: MapPin): HTMLElement {
  const box = document.createElement('div');
  box.className = `live-pin live-pin--${pin.kind}${pin.me ? ' live-pin--me' : ''}${pin.stale ? ' live-pin--stale' : ''}`;
  const dot = document.createElement('span');
  dot.className = 'live-pin__dot';
  const label = document.createElement('span');
  label.className = 'live-pin__label';
  label.textContent = pin.label;
  box.append(dot, label);
  return box;
}

const at = (point: Point): L.LatLngTuple => [point.latitude, point.longitude];

export default function LiveMap({ pins }: { pins: MapPin[] }) {
  const holder = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  /** The pins the view was last fitted to. A new pin moves the view; a pin that only moves does not. */
  const fitted = useRef('');

  useEffect(() => {
    if (!holder.current) return;
    const created = L.map(holder.current, { zoomControl: true, attributionControl: true }).setView([30.4, 69.3], 5);
    L.tileLayer(TILE_URL, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" rel="noreferrer">OpenStreetMap</a> contributors',
      // OpenStreetMap asks to be told which website is showing its map. It
      // is told the site's address only, never the page.
      referrerPolicy: 'strict-origin-when-cross-origin',
    }).addTo(created);
    // Only the credit the map pictures require.
    created.attributionControl.setPrefix(false);
    map.current = created;
    const drawn = markers.current;
    return () => {
      created.remove();
      map.current = null;
      drawn.clear();
      fitted.current = '';
    };
  }, []);

  useEffect(() => {
    const view = map.current;
    if (!view) return;
    const drawn = markers.current;
    const wanted = new Set(pins.map((pin) => pin.key));
    for (const [key, marker] of drawn) {
      if (!wanted.has(key)) {
        marker.remove();
        drawn.delete(key);
      }
    }
    for (const pin of pins) {
      const icon = L.divIcon({ html: pinElement(pin), className: '', iconSize: [0, 0] });
      const existing = drawn.get(pin.key);
      if (existing) {
        existing.setLatLng(at(pin.point)).setIcon(icon);
      } else {
        // The list under the map says the same in words, so the pins are kept out of the tab order.
        drawn.set(pin.key, L.marker(at(pin.point), { icon, keyboard: false, interactive: false, zIndexOffset: pin.kind === 'driver' ? 500 : pin.me ? 400 : 0 }).addTo(view));
      }
    }
    const keys = [...wanted].sort().join('|');
    if (pins.length > 0 && keys !== fitted.current) {
      fitted.current = keys;
      view.fitBounds(L.latLngBounds(pins.map((pin) => at(pin.point))), { padding: [48, 48], maxZoom: 15 });
    }
  }, [pins]);

  return <div ref={holder} role="application" aria-label="Street map of this request. The list below says the same in words." className="relative isolate z-0 h-80 w-full overflow-hidden rounded-xl sm:h-96" />;
}
