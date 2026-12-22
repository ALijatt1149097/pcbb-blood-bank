// Pieces shared by the blood drive screens: the label that says what state a
// drive is in, the date block, and one line of a list of drives.
import { msg, t } from '../lib/i18n';
import { timeText } from '../lib/visits';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Ban, CalendarCheck, CircleCheck, CircleX, Clock, Hourglass, UserCheck, UserX, Users, type LucideIcon } from 'lucide-react';
import { bankToday, dayParts, daysUntil, inDaysText, placesText, type DrivePublic, type SignupStatus } from '../lib/outreach';
import { Chip } from './supply';

type Tone = 'green' | 'amber' | 'red' | 'blue' | 'grey';

/** What to call the state of a drive. An approved drive reads differently before, on and after its day. */
export function driveState(drive: Pick<DrivePublic, 'status' | 'day' | 'placesLeft'>): { label: string; tone: Tone; icon: LucideIcon } {
  switch (drive.status) {
    case 'PROPOSED':
      return { label: msg('Waiting for the blood bank'), tone: 'amber', icon: Clock };
    case 'DECLINED':
      return { label: msg('Not approved'), tone: 'red', icon: CircleX };
    case 'CANCELLED':
      return { label: msg('Cancelled'), tone: 'grey', icon: Ban };
    case 'COMPLETED':
      return { label: msg('Took place'), tone: 'green', icon: CircleCheck };
    case 'APPROVED':
      if (daysUntil(bankToday(), drive.day) < 0) return { label: msg('Day has passed, to be closed'), tone: 'amber', icon: Hourglass };
      if (drive.placesLeft === 0) return { label: msg('Full'), tone: 'blue', icon: Users };
      return { label: msg('Open for sign-up'), tone: 'green', icon: CalendarCheck };
  }
}

export function DriveChip({ drive }: { drive: Pick<DrivePublic, 'status' | 'day' | 'placesLeft'> }) {
  const { label, tone, icon } = driveState(drive);
  return (
    <Chip tone={tone} icon={icon}>
      {t(label)}
    </Chip>
  );
}

const SIGNUP_LOOK: Record<SignupStatus, { label: string; tone: Tone; icon: LucideIcon }> = {
  SIGNED_UP: { label: msg('Has a place'), tone: 'blue', icon: CalendarCheck },
  ATTENDED: { label: msg('Came'), tone: 'green', icon: UserCheck },
  NO_SHOW: { label: msg('Did not come'), tone: 'grey', icon: UserX },
  CANCELLED: { label: msg('Cancelled'), tone: 'grey', icon: Ban },
};

export function SignupChip({ status }: { status: SignupStatus }) {
  const look = SIGNUP_LOOK[status];
  return (
    <Chip tone={look.tone} icon={look.icon}>
      {t(look.label)}
    </Chip>
  );
}

/** The day of a drive as a small calendar leaf: Fri, 25, Dec. */
export function DateBlock({ day }: { day: string }) {
  const { weekday, date, month } = dayParts(day);
  return (
    <span className="flex w-16 shrink-0 flex-col items-center rounded-xl bg-brand-50 py-2 leading-none text-brand-800" aria-hidden="true">
      <span className="text-xs font-semibold uppercase tracking-wide">{weekday}</span>
      <span className="mt-1 font-display text-2xl font-extrabold tabular-nums">{date}</span>
      <span className="mt-1 text-xs font-semibold uppercase tracking-wide">{month}</span>
    </span>
  );
}

/**
 * One drive in a list: the day, who hosts it, where and when, and how many
 * places are left. The whole line leads to the drive. `aside` replaces the
 * places on the right, for lists that have something else to say there.
 */
export function DriveRow({ drive, aside, level = 3 }: { drive: DrivePublic; aside?: ReactNode; level?: 2 | 3 }) {
  const Heading = level === 2 ? 'h2' : 'h3';
  const days = daysUntil(bankToday(), drive.day);
  return (
    <li className="relative flex flex-wrap items-center gap-x-5 gap-y-3 py-5 has-[a:hover]:bg-slate-50 sm:flex-nowrap">
      <DateBlock day={drive.day} />
      <div className="min-w-0 flex-1 basis-56">
        <Heading className="font-display text-xl font-bold tracking-tight text-slate-950">
          <Link to={`/drives/${drive.id}`} className="after:absolute after:inset-0 hover:underline">
            <bdi>{drive.organisation}</bdi>
          </Link>
        </Heading>
        <p className="mt-0.5 text-slate-700">
          <bdi>{drive.venue}, {drive.city}</bdi>
        </p>
        <p className="text-sm text-slate-600">
          <span className="sr-only">{dayParts(drive.day).weekday} {dayParts(drive.day).date} {dayParts(drive.day).month}, </span>
          {t('{from} to {to}', { from: timeText(drive.startTime), to: timeText(drive.endTime) })}, {inDaysText(days)}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
        {aside ?? (
          <>
            <DriveChip drive={drive} />
            {drive.open && <span className="text-sm text-slate-700">{placesText(drive)}</span>}
          </>
        )}
      </div>
    </li>
  );
}
