// The picture at the top of the home page: the eight blood groups as a
// cluster of drops. It is drawn here as shapes (SVG), not loaded as an image
// file, so it stays sharp at any size and adds almost nothing to the
// download. It is decoration: a screen reader skips it.

/** The outline of one drop, drawn in a small 32 by 32 space. */
const DROP = 'M16 3C11 10 7 15 7 20a9 9 0 0 0 18 0c0-5-4-10-9-17z';

/** The part of the drawing that is shown: every layer uses the same one, so they line up. */
const VIEW = '0 22 524 520';

interface Drop {
  group: string;
  /** Where the round part of the drop sits in the picture, and how big the drop is. */
  x: number;
  y: number;
  size: number;
  fill: string;
  ink: string;
}

/**
 * The drops, in three layers. Each layer rises and settles as one piece, at
 * its own moment, so the picture moves gently without every drop being
 * redrawn many times a second (which would drain a phone's battery).
 */
const LAYERS: { delay: number; drops: Drop[] }[] = [
  { delay: 0, drops: [{ group: 'O+', x: 262, y: 304, size: 10.5, fill: 'url(#drop-main)', ink: '#fff' }] },
  {
    delay: 2.3,
    drops: [
      { group: 'B+', x: 414, y: 214, size: 5.6, fill: '#991b1b', ink: '#fff' },
      { group: 'AB+', x: 126, y: 398, size: 4.2, fill: '#fecaca', ink: '#7f1d1d' },
      { group: 'O−', x: 196, y: 96, size: 3.1, fill: '#fca5a5', ink: '#5f1518' },
      { group: 'B−', x: 262, y: 466, size: 3.0, fill: '#fee2e2', ink: '#7f1d1d' },
    ],
  },
  {
    delay: 4.6,
    drops: [
      { group: 'A+', x: 112, y: 232, size: 5.1, fill: '#7f1d1d', ink: '#fff' },
      { group: 'A−', x: 410, y: 394, size: 4.4, fill: '#fca5a5', ink: '#5f1518' },
      { group: 'AB−', x: 338, y: 84, size: 2.7, fill: '#fee2e2', ink: '#7f1d1d' },
    ],
  },
];

const layer = 'absolute inset-0 h-full w-full';

export function DropCluster({ className = '' }: { className?: string }) {
  return (
    <div dir="ltr" className={`relative aspect-[524/520] ${className}`} aria-hidden="true">
      {/* A soft glow and three fine rings, so the drops read as one group. These stay still. */}
      <svg viewBox={VIEW} className={layer} focusable="false">
        <defs>
          {/* The red of the large drop. It is described once here and used by the layer above. */}
          <linearGradient id="drop-main" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#dc2626" />
            <stop offset="1" stopColor="#991b1b" />
          </linearGradient>
          <radialGradient id="drop-glow" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#fecaca" stopOpacity="0.9" />
            <stop offset="1" stopColor="#fecaca" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="262" cy="280" r="250" fill="url(#drop-glow)" />
        <circle cx="262" cy="280" r="128" fill="none" stroke="#fca5a5" strokeOpacity="0.55" strokeWidth="1.5" />
        <circle cx="262" cy="280" r="188" fill="none" stroke="#fca5a5" strokeOpacity="0.4" strokeWidth="1.5" strokeDasharray="2 9" strokeLinecap="round" />
        <circle cx="262" cy="280" r="244" fill="none" stroke="#fca5a5" strokeOpacity="0.3" strokeWidth="1.5" />
      </svg>

      {LAYERS.map(({ delay, drops }) => (
        <svg key={delay} viewBox={VIEW} className={`${layer} drift`} style={{ animationDelay: `-${delay}s` }} focusable="false">
          {drops.map((drop) => (
            // The drop is drawn small, then moved into place and enlarged.
            <g key={drop.group} transform={`translate(${drop.x - 16 * drop.size} ${drop.y - 20 * drop.size}) scale(${drop.size})`}>
              <path d={DROP} fill={drop.fill} />
              {/* A thin highlight, as on something wet. */}
              <path d="M11.3 19.4c.2-2 1.2-3.9 2.5-5.7" fill="none" stroke="#fff" strokeOpacity="0.32" strokeWidth="1" strokeLinecap="round" />
              <text
                x="16"
                y={drop.group.length > 2 ? 22.6 : 22.9}
                textAnchor="middle"
                fontSize={drop.group.length > 2 ? 4.6 : 5.8}
                fontWeight="800"
                fill={drop.ink}
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {drop.group}
              </text>
            </g>
          ))}
        </svg>
      ))}
    </div>
  );
}
