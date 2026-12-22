// A map of places, drawn by the app itself.
//
// The app may not load pictures from other websites (see the Content
// Security Policy in nginx.conf), so it cannot use the usual map tiles with
// streets on them. Instead it draws the outline of Pakistan and puts markers
// on it. That is enough to answer "where is it, and how far from me?".
//
// Two ways to look at it:
//   view="country"  all of Pakistan, for places spread over the country.
//   view="fit"      zoomed to the markers, for a few places close together
//                   (a donor, a driver, a centre). It zooms again by itself
//                   when they move.
//
// The markers are real buttons, so they work with a keyboard and a screen
// reader. A map is still hard to use without sight or on a small phone, so
// every screen that shows one also lists the same places as text.
import { useMemo } from 'react';
import type { LucideIcon } from 'lucide-react';
import { KM_PER_UNIT, project, type Point } from '../../lib/geo';
import { OUTLINE } from '../../lib/pakistanOutline';

const TONES = {
  red: 'bg-brand-600 text-white',
  blue: 'bg-blue-700 text-white',
  amber: 'bg-amber-700 text-white',
  green: 'bg-green-700 text-white',
  slate: 'bg-slate-700 text-white',
};
export type MarkerTone = keyof typeof TONES;

export interface MapMarker extends Point {
  id: string;
  /** Read out by a screen reader, and drawn beside the marker when `showLabels` is on. */
  label: string;
  /** More for a screen reader than fits beside the marker, for example "blood centre and 2 hospitals". */
  detail?: string;
  /** The shape inside the marker. Each kind of place has its own, so the kinds do not differ by colour alone. */
  icon: LucideIcon;
  tone: MarkerTone;
  /** A short text on the marker's corner, such as a count. */
  badge?: string;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const COUNTRY: Box = { x: 0, y: 0, width: OUTLINE.width, height: OUTLINE.height };
/** How wide a zoomed map is for its height. */
const FIT_ASPECT = 4 / 3;
/** A zoomed map never shows less than this many units across (about 5 km). */
const FIT_MIN_WIDTH = 4.5;

/** The part of the flat map that holds every marker, with room around them. */
function boxAround(points: { x: number; y: number }[]): Box {
  if (points.length === 0) return COUNTRY;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  let width = Math.max(...xs) - Math.min(...xs);
  let height = Math.max(...ys) - Math.min(...ys);
  const centreX = (Math.max(...xs) + Math.min(...xs)) / 2;
  const centreY = (Math.max(...ys) + Math.min(...ys)) / 2;
  // Room around the outermost markers, so they and their labels are not cut off.
  width = Math.max(width * 1.5, FIT_MIN_WIDTH);
  height = Math.max(height * 1.5, FIT_MIN_WIDTH / FIT_ASPECT);
  if (width / height < FIT_ASPECT) width = height * FIT_ASPECT;
  else height = width / FIT_ASPECT;
  return { x: centreX - width / 2, y: centreY - height / 2, width, height };
}

/**
 * Markers that would sit on top of each other (Islamabad and Rawalpindi are
 * 15 km apart, a few pixels on a map of the country) are moved apart just far
 * enough to be told apart and pressed. Positions are fractions of the map's
 * width and height. The same input always gives the same picture.
 */
function spread(points: { x: number; y: number }[], gap: number): { x: number; y: number }[] {
  const out = points.map((p) => ({ ...p }));
  for (let round = 0; round < 12; round++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i]!;
        const b = out[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let distance = Math.hypot(dx, dy);
        if (distance >= gap) continue;
        if (distance < 1e-6) {
          // Exactly the same spot: part them sideways.
          dx = 1;
          dy = 0;
          distance = 1;
        }
        const push = (gap - distance) / 2;
        a.x -= (dx / distance) * push;
        a.y -= (dy / distance) * push;
        b.x += (dx / distance) * push;
        b.y += (dy / distance) * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return out;
}

const NICE_KM = [500, 200, 100, 50, 20, 10, 5, 2, 1];

export function PlaceMap({
  label,
  markers,
  view = 'country',
  lines = [],
  selectedId = null,
  onSelect,
  showLabels = true,
  className = '',
}: {
  /** What the map shows, for screen readers: "Map of PCBB centres, hospitals and blood drives". */
  label: string;
  markers: MapMarker[];
  view?: 'country' | 'fit';
  /** Straight lines between markers, by their ids: a trip from one to the other. */
  lines?: { from: string; to: string }[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Whether each marker's label is written beside it. */
  showLabels?: boolean;
  className?: string;
}) {
  const placed = useMemo(() => {
    const flat = markers.map(project);
    const box = view === 'fit' ? boxAround(flat) : COUNTRY;
    // As fractions of the box: 0 is the left or top edge, 1 the right or bottom.
    const at = flat.map((p) => ({ x: (p.x - box.x) / box.width, y: (p.y - box.y) / box.height }));
    return { box, at: spread(at, 0.06) };
  }, [markers, view]);
  const { box, at } = placed;

  // A scale bar: the longest round distance that fits in a quarter of the map.
  const widthKm = box.width * KM_PER_UNIT;
  const scaleKm = NICE_KM.find((km) => km <= widthKm * 0.28) ?? 1;
  const indexOf = new Map(markers.map((marker, index) => [marker.id, index]));

  return (
    <div
      role="group"
      aria-label={label}
      className={`relative w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 ${className}`}
      style={{ aspectRatio: `${box.width} / ${box.height}` }}
    >
      <svg viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <path d={OUTLINE.path} fillRule="evenodd" className="fill-(--pcbb-surface) stroke-slate-400" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>

      {/* The lines are drawn between the markers as they are shown, moved-apart ones included. */}
      {lines.length > 0 && (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
          {lines.map((line) => {
            const from = at[indexOf.get(line.from) ?? -1];
            const to = at[indexOf.get(line.to) ?? -1];
            if (!from || !to) return null;
            return (
              <line
                key={`${line.from}-${line.to}`}
                x1={from.x * 100} y1={from.y * 100} x2={to.x * 100} y2={to.y * 100}
                className="stroke-slate-600" strokeWidth="2" strokeDasharray="6 5" strokeLinecap="round" vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
      )}

      {markers.map((marker, index) => {
        const spot = at[index]!;
        const selected = marker.id === selectedId;
        const Icon = marker.icon;
        // The label goes to the right, unless the edge of the map or another marker is in the way there.
        const labelLeft = spot.x > (marker.label.length > 12 ? 0.55 : 0.8) || at.some((other) => other !== spot && other.x > spot.x && other.x - spot.x < 0.22 && Math.abs(other.y - spot.y) < 0.05);
        const name = marker.detail ? `${marker.label}: ${marker.detail}` : marker.label;
        const look = `fixed-colours grid h-8 w-8 place-items-center rounded-full shadow-sm ring-2 ${TONES[marker.tone]} ${selected ? 'scale-125 ring-slate-950' : 'ring-white'}`;
        const inside = (
          <>
            <Icon className="h-4 w-4" aria-hidden="true" />
            {marker.badge && (
              <span className="absolute -right-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-white px-0.5 text-[10px] font-bold leading-none text-slate-900 ring-1 ring-slate-400" aria-hidden="true">
                {marker.badge}
              </span>
            )}
          </>
        );
        return (
          <div
            key={marker.id}
            className="absolute -translate-x-1/2 -translate-y-1/2 transition-[left,top] duration-700 ease-out motion-reduce:transition-none"
            style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%`, zIndex: selected ? 20 : 10 }}
          >
            {onSelect ? (
              <button type="button" aria-pressed={selected} aria-label={name} onClick={() => onSelect(marker.id)} className={`relative transition-transform ${look}`}>
                {inside}
              </button>
            ) : (
              <span role="img" aria-label={name} className={`relative ${look}`}>
                {inside}
              </span>
            )}
            {showLabels && (
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap rounded bg-white/85 px-1 text-xs font-semibold leading-tight text-slate-900 ${
                  labelLeft ? 'right-full mr-1.5' : 'left-full ml-1.5'
                } ${selected ? 'fixed-colours bg-slate-950 text-white' : ''}`}
              >
                {marker.label}
              </span>
            )}
          </div>
        );
      })}

      {/* The scale: a bar as long as a round distance on the ground. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-2 px-2 text-[11px] font-medium leading-none text-slate-700" aria-hidden="true">
        <div className="h-1.5 border-x-2 border-b-2 border-slate-600" style={{ width: `${(scaleKm / widthKm) * 100}%` }} />
        <span className="mt-1 block">{scaleKm} km</span>
      </div>
    </div>
  );
}
