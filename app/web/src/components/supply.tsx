// Pieces shared by the stock and hospital request screens: the small
// coloured labels that say what state something is in, the grid of blood
// groups, and the page buttons under a list.
//
// Every label carries an icon and words as well as a colour, so the meaning
// never depends on being able to tell the colours apart.
import type { ReactNode } from 'react';
import {
  Ban, CircleAlert, CircleCheck, CircleX, Clock, FlaskConical, PackageCheck, Siren, Trash2, TriangleAlert, Truck, type LucideIcon,
} from 'lucide-react';
import {
  REQUEST_STATUS_LABELS, URGENCY_LABELS, type GroupStock, type RequestStatus, type StockLevel, type UnitStatus, type Urgency,
} from '../api';
import { bags } from '../lib/format';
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
  if (unit.status === 'DISCARDED') return { label: 'Removed', tone: 'grey', icon: Trash2 };
  if (unit.status === 'ISSUED') return { label: 'Sent to hospital', tone: 'blue', icon: Truck };
  if (unit.expired) return { label: 'Expired', tone: 'red', icon: CircleX };
  if (unit.status === 'RESERVED') return { label: 'Reserved', tone: 'blue', icon: PackageCheck };
  if (unit.status === 'QUARANTINE') return { label: 'Waiting for tests', tone: 'amber', icon: FlaskConical };
  return { label: 'In stock', tone: 'green', icon: CircleCheck };
}

export function UnitChip({ unit }: { unit: { status: UnitStatus; expired: boolean } }) {
  const { label, tone, icon } = unitState(unit);
  return (
    <Chip tone={tone} icon={icon}>
      {label}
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
      {REQUEST_STATUS_LABELS[status]}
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
      {URGENCY_LABELS[urgency]}
    </Chip>
  );
}

const LEVEL_LOOK: Record<StockLevel, { label: string; tone: Tone; icon: LucideIcon }> = {
  OK: { label: 'Enough', tone: 'green', icon: CircleCheck },
  LOW: { label: 'Running low', tone: 'amber', icon: TriangleAlert },
  OUT: { label: 'None in stock', tone: 'red', icon: CircleAlert },
};

/**
 * The eight blood groups with how many usable bags there are of each. When
 * `linkFor` is given, each group is a link (to the list of those bags).
 */
export function StockGrid({ groups, linkFor }: { groups: GroupStock[]; linkFor?: (group: string) => ReactNode }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {groups.map((group) => {
        const look = LEVEL_LOOK[group.level];
        return (
          <li key={group.bloodGroup} className="relative rounded-xl border border-slate-200 bg-white p-4 has-[a:hover]:border-brand-600">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold text-brand-700">{group.bloodGroup}</span>
              <span className="text-2xl font-bold tabular-nums">{group.available}</span>
            </div>
            <p className="mt-0.5 text-right text-sm text-slate-600">{group.available === 1 ? 'bag' : 'bags'} in stock</p>
            <div className="mt-2">
              <Chip tone={look.tone} icon={look.icon}>
                {look.label}
              </Chip>
            </div>
            {group.expiringSoon ? <p className="mt-2 text-sm text-slate-700">{bags(group.expiringSoon)} to use first</p> : null}
            {linkFor?.(group.bloodGroup)}
          </li>
        );
      })}
    </ul>
  );
}

/** Previous and Next under a list, with "Page 2 of 5" between them. Hidden when there is only one page. */
export function Pager({ page, total, pageSize, onChange }: { page: number; total: number; pageSize: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages === 1) return null;
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-between">
      <Button variant="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </Button>
      <span className="text-sm text-slate-700">
        Page {page} of {pages}
      </span>
      <Button variant="secondary" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        Next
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
