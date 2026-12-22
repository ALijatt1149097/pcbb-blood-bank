// Pieces shared by the stock and hospital request screens: the small
// coloured labels that say what state something is in, the list of blood
// groups with a bar for each, and the page buttons under a list.
//
// Every label carries an icon and words as well as a colour, so the meaning
// never depends on being able to tell the colours apart.
import { msg, t } from '../lib/i18n';
import type { ReactNode } from 'react';
import {
  Ban, CircleAlert, CircleCheck, CircleX, Clock, FlaskConical, PackageCheck, Siren, Trash2, TriangleAlert, Truck, type LucideIcon,
} from 'lucide-react';
import {
  REQUEST_STATUS_LABELS, URGENCY_LABELS, type GroupStock, type RequestStatus, type StockLevel, type UnitStatus, type Urgency,
} from '../api';
import { Button } from './ui';

const TONES = {
  green: 'bg-green-100 text-green-900',
  amber: 'bg-amber-100 text-amber-950',
  red: 'bg-red-100 text-red-900',
  blue: 'bg-blue-100 text-blue-900',
  grey: 'bg-slate-200 text-slate-800',
};
type Tone = keyof typeof TONES;

export function Chip({ tone, icon: Icon, children }: { tone: Tone; icon: LucideIcon; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-semibold ${TONES[tone]}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {children}
    </span>
  );
}

/** What to call the state of a bag. A bag past its date reads "Expired" whatever shelf it is on. */
export function unitState(unit: { status: UnitStatus; expired: boolean }): { label: string; tone: Tone; icon: LucideIcon } {
  if (unit.status === 'DISCARDED') return { label: msg('Removed'), tone: 'grey', icon: Trash2 };
  if (unit.status === 'ISSUED') return { label: msg('Sent to hospital'), tone: 'blue', icon: Truck };
  if (unit.expired) return { label: msg('Expired'), tone: 'red', icon: CircleX };
  if (unit.status === 'RESERVED') return { label: msg('Reserved'), tone: 'blue', icon: PackageCheck };
  if (unit.status === 'QUARANTINE') return { label: msg('Waiting for tests'), tone: 'amber', icon: FlaskConical };
  return { label: msg('In stock'), tone: 'green', icon: CircleCheck };
}

export function UnitChip({ unit }: { unit: { status: UnitStatus; expired: boolean } }) {
  const { label, tone, icon } = unitState(unit);
  return (
    <Chip tone={tone} icon={icon}>
      {t(label)}
    </Chip>
  );
}

const REQUEST_LOOK: Record<RequestStatus, { tone: Tone; icon: LucideIcon }> = {
  PENDING: { tone: 'amber', icon: Clock },
  APPROVED: { tone: 'blue', icon: PackageCheck },
  DISPATCHED: { tone: 'blue', icon: Truck },
  DELIVERED: { tone: 'green', icon: CircleCheck },
  REJECTED: { tone: 'red', icon: CircleX },
  CANCELLED: { tone: 'grey', icon: Ban },
};

export function RequestChip({ status }: { status: RequestStatus }) {
  return (
    <Chip tone={REQUEST_LOOK[status].tone} icon={REQUEST_LOOK[status].icon}>
      {t(REQUEST_STATUS_LABELS[status])}
    </Chip>
  );
}

const URGENCY_LOOK: Record<Urgency, { tone: Tone; icon: LucideIcon }> = {
  EMERGENCY: { tone: 'red', icon: Siren },
  URGENT: { tone: 'amber', icon: TriangleAlert },
  ROUTINE: { tone: 'grey', icon: Clock },
};

export function UrgencyChip({ urgency }: { urgency: Urgency }) {
  return (
    <Chip tone={URGENCY_LOOK[urgency].tone} icon={URGENCY_LOOK[urgency].icon}>
      {t(URGENCY_LABELS[urgency])}
    </Chip>
  );
}

const LEVEL_LOOK: Record<StockLevel, { label: string; tone: Tone; icon: LucideIcon }> = {
  OK: { label: msg('Enough'), tone: 'green', icon: CircleCheck },
  LOW: { label: msg('Running low'), tone: 'amber', icon: TriangleAlert },
  OUT: { label: msg('None in stock'), tone: 'red', icon: CircleAlert },
};

/** One line of a bar list: a blood group, a number, and anything worth flagging about it. */
export interface GroupBar {
  group: string;
  count: number;
  /** The word after the number, such as "bags" or "donors". */
  unit: string;
  /** Labels or a short note shown after the number, for example "Running low". */
  flags?: ReactNode;
  /** A link that covers the whole line. */
  link?: ReactNode;
}

/**
 * A number for each blood group, drawn as one bar per group in a single
 * panel. The bars share one scale, so the longest bar is the largest number
 * and the eye can compare the groups at a glance. Each number is also written
 * out, so nothing depends on judging the length of a bar. The groups keep
 * their usual order (A+, A-, B+ ...), which is how staff look them up.
 *
 * `quiet` draws the bars in grey, for a list that is background information
 * and should not compete with the red one beside it.
 */
export function GroupBars({ rows, quiet = false }: { rows: GroupBar[]; quiet?: boolean }) {
  const most = Math.max(1, ...rows.map((row) => row.count));
  const flagged = rows.some((row) => row.flags);
  return (
    <ul className="divide-y divide-slate-100 rounded-2xl bg-white px-3 py-1.5 ring-1 ring-slate-200 sm:px-5">
      {rows.map((row) => (
        <li
          key={row.group}
          className={`relative grid grid-cols-[2.5rem_minmax(0,1fr)_5.75rem] items-center gap-x-3 gap-y-1 rounded-lg px-1 py-3 has-[a:hover]:bg-slate-50 ${
            flagged ? 'sm:grid-cols-[2.75rem_minmax(0,1fr)_5.75rem_14rem]' : 'sm:grid-cols-[2.75rem_minmax(0,1fr)_5.75rem]'
          }`}
        >
          <bdi dir="ltr" className="text-start font-display text-lg font-bold text-slate-950 rtl:text-end">{row.group}</bdi>
          {/* The bar starts at a thin line on the left, is square there and rounded at its far end. */}
          <span className="block h-3 border-s border-slate-300" aria-hidden="true">
            <span
              className={`block h-full rounded-e-[4px] ${quiet ? 'bg-slate-500' : 'bg-brand-600'}`}
              style={{ width: `${(row.count / most) * 100}%` }}
            />
          </span>
          <span className="whitespace-nowrap text-end">
            <span className="text-lg font-bold tabular-nums text-slate-950">{row.count}</span>{' '}
            <span className="text-sm text-slate-600">{row.unit}</span>
          </span>
          {/* On a phone the flags go on a second line, under the bar. */}
          {row.flags && (
            <span className="col-span-2 col-start-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700 sm:col-span-1 sm:col-start-4">{row.flags}</span>
          )}
          {row.link}
        </li>
      ))}
    </ul>
  );
}

/**
 * The eight blood groups with how many usable bags there are of each. A
 * group that is low or empty says so in words. When `linkFor` is given, each
 * line is a link (to the list of those bags).
 */
export function StockGrid({ groups, linkFor }: { groups: GroupStock[]; linkFor?: (group: string) => ReactNode }) {
  return (
    <GroupBars
      rows={groups.map((group) => {
        const look = LEVEL_LOOK[group.level];
        return {
          group: group.bloodGroup,
          count: group.available,
          unit: group.available === 1 ? t('bag') : t('bags'),
          flags:
            group.level !== 'OK' || group.expiringSoon ? (
              <>
                {/* A group with enough bags needs no label: only the ones that need attention get one. */}
                {group.level !== 'OK' && (
                  <Chip tone={look.tone} icon={look.icon}>
                    {t(look.label)}
                  </Chip>
                )}
                {group.expiringSoon ? <span>{t('{n} to use first', { n: group.expiringSoon })}</span> : null}
              </>
            ) : undefined,
          link: linkFor?.(group.bloodGroup),
        };
      })}
    />
  );
}

/** Previous and Next under a list, with "Page 2 of 5" between them. Hidden when there is only one page. */
export function Pager({ page, total, pageSize, onChange }: { page: number; total: number; pageSize: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages === 1) return null;
  return (
    <nav aria-label={t('Pages')} className="mt-4 flex items-center justify-between">
      <Button variant="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        {t('Previous')}
      </Button>
      <span className="text-sm text-slate-700">
        {t('Page {page} of {pages}', { page, pages })}
      </span>
      <Button variant="secondary" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        {t('Next')}
      </Button>
    </nav>
  );
}

/** A row of choices where one is "the current one", such as the tabs above a list. */
export function FilterLinks<T extends string>({
  label, options, current, onChange,
}: {
  label: string;
  options: { value: T; label: string; count?: number; alert?: boolean }[];
  current: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => {
        const active = option.value === current;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold ${
              active ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            {option.label}
            {option.count !== undefined && (
              <span
                className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${
                  active ? 'bg-white/20 text-white' : option.alert && option.count > 0 ? 'bg-red-100 text-red-900' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Label and value pairs, lined up. */
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-slate-600">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
