// One small line chart: the expected stock of one blood group, day by day.
//
// The app loads nothing from other websites, so the chart is drawn here: the
// line and its shading as SVG, and every word as ordinary text on top, so the
// letters stay sharp at any width. All eight charts are drawn alike, which
// makes them easy to compare at a glance.
//
// Moving the pointer over the chart, or the arrow keys once it has the
// keyboard, reads out single days. The table under the charts holds the same
// numbers for anyone who prefers them that way.
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatDay, type ForecastGroup } from '../lib/outreach';
import { t } from '../lib/i18n';

// One series, so one colour: the first blue of the chart palette. Words stay in the text colours.
const LINE = '#257de0';
const WASH = 'rgba(37, 125, 224, 0.10)';

const bagsText = (stock: number): string => (stock === 1 ? t('1 bag') : t('{n} bags', { n: stock }));

export function ForecastChart({ group, low }: { group: ForecastGroup; low: number }) {
  const [at, setAt] = useState<number | null>(null);
  const points = group.points;
  const last = points.length - 1;
  // Each chart has its own height scale, always tall enough to show the low mark.
  const top = Math.max(low * 2, Math.ceil(Math.max(...points.map((point) => point.stock)) * 1.15));
  const x = (index: number) => (index / last) * 100;
  const y = (stock: number) => 100 - (stock / top) * 100;
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(2)},${y(point.stock).toFixed(2)}`).join('');
  const shown = at === null ? null : points[at]!;

  function onPointer(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    setAt(Math.min(last, Math.max(0, Math.round(((event.clientX - box.left) / box.width) * last))));
  }
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const now = at ?? 0;
    const next = { ArrowRight: now + 1, ArrowUp: now + 1, ArrowLeft: now - 1, ArrowDown: now - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setAt(Math.min(last, Math.max(0, next)));
  }

  return (
    <div className="relative mt-3 pb-5 pl-7" dir="ltr">
      {/* The height scale: nothing at the bottom, the tallest value at the top. */}
      <span className="absolute left-0 top-0 -translate-y-1/2 text-[11px] tabular-nums text-slate-600" aria-hidden="true">{top}</span>
      <span className="absolute bottom-5 left-0 translate-y-1/2 text-[11px] tabular-nums text-slate-600" aria-hidden="true">0</span>

      <div
        role="slider"
        tabIndex={0}
        aria-label={t('{group}: expected bags in stock, day by day', { group: group.bloodGroup })}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at ?? 0}
        aria-valuetext={`${formatDay((shown ?? points[0]!).day)}: ${bagsText((shown ?? points[0]!).stock)}`}
        className="relative h-28 cursor-crosshair touch-pan-y rounded-sm outline-offset-4"
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        onPointerLeave={() => setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={onKey}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          <line x1="0" x2="100" y1="0" y2="0" className="stroke-slate-200" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <line x1="0" x2="100" y1="100" y2="100" className="stroke-slate-300" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <path d={`${line}L100,100L0,100Z`} fill={WASH} />
          {/* The low mark: below this line the group counts as running low. */}
          <line x1="0" x2="100" y1={y(low)} y2={y(low)} className="stroke-slate-600" strokeWidth="1.5" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
          <path d={line} fill="none" stroke={LINE} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {/* The label sits on the side of the dashed line that the blue line ends away from. */}
        <span
          className={`absolute right-0 text-[11px] font-medium leading-none text-slate-700 ${points[last]!.stock >= low ? 'pt-1' : '-translate-y-full pb-1'}`}
          style={{ top: `${y(low)}%` }}
          aria-hidden="true"
        >
          {t('low mark {n}', { n: low })}
        </span>

        {/* Where the line ends, with its value. */}
        <span className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white" style={{ left: '100%', top: `${y(points[last]!.stock)}%`, background: LINE }} aria-hidden="true" />

        {shown && at !== null && (
          <>
            <span className="pointer-events-none absolute inset-y-0 w-px bg-slate-400" style={{ left: `${x(at)}%` }} aria-hidden="true" />
            <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white" style={{ left: `${x(at)}%`, top: `${y(shown.stock)}%`, background: LINE }} aria-hidden="true" />
            <span
              className={`pointer-events-none absolute -top-2 z-10 -translate-y-full whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-slate-50 shadow ${
                at > last / 2 ? '-translate-x-full' : ''
              }`}
              style={{ left: `${x(at)}%` }}
              aria-hidden="true"
            >
              <bdi>{formatDay(shown.day).replace(/[،,]? \d{4}$/, '')}: <strong className="font-semibold tabular-nums">{bagsText(shown.stock)}</strong></bdi>
            </span>
          </>
        )}
      </div>

      <div className="absolute inset-x-0 bottom-0 flex justify-between pl-7 text-[11px] text-slate-600" aria-hidden="true">
        <span>{t('Today')}</span>
        <span>{t('+{n} days', { n: Math.round(last / 2) })}</span>
        <span>+{last}</span>
      </div>
    </div>
  );
}
