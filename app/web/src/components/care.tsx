// Pieces shared by the ride and gift screens: the small coloured labels,
// the progress line of a ride, and the note that says the partners are
// simulated.
//
// As everywhere in the app, a label carries an icon and words as well as a
// colour, so its meaning never depends on telling colours apart.
import { msg, rich, t } from '../lib/i18n';
import { Ban, Bike, Building2, Car, Check, CircleCheck, CircleX, Clock, Gift as GiftIcon, House, Navigation, UserRound, type LucideIcon } from 'lucide-react';
import { formatDateTime } from '../lib/format';
import { GIFT_STATE_LABELS, RIDE_STATUS_LABELS, type GiftState, type RideDetail, type RidePartner, type RideStatus } from '../lib/care';
import { Chip } from './supply';

type Tone = 'green' | 'amber' | 'red' | 'blue' | 'grey';

const RIDE_LOOK: Record<RideStatus, { tone: Tone; icon: LucideIcon }> = {
  BOOKED: { tone: 'amber', icon: Clock },
  DRIVER_ASSIGNED: { tone: 'blue', icon: Navigation },
  ARRIVED: { tone: 'blue', icon: UserRound },
  ON_TRIP: { tone: 'blue', icon: Navigation },
  COMPLETED: { tone: 'green', icon: CircleCheck },
  CANCELLED: { tone: 'grey', icon: Ban },
};

export function RideChip({ status }: { status: RideStatus }) {
  return (
    <Chip tone={RIDE_LOOK[status].tone} icon={RIDE_LOOK[status].icon}>
      {t(RIDE_STATUS_LABELS[status])}
    </Chip>
  );
}

const GIFT_LOOK: Record<GiftState, { tone: Tone; icon: LucideIcon }> = {
  READY: { tone: 'green', icon: GiftIcon },
  COLLECTED: { tone: 'grey', icon: CircleCheck },
  EXPIRED: { tone: 'red', icon: CircleX },
};

export function GiftChip({ state }: { state: GiftState }) {
  return (
    <Chip tone={GIFT_LOOK[state].tone} icon={GIFT_LOOK[state].icon}>
      {t(GIFT_STATE_LABELS[state])}
    </Chip>
  );
}

/** A motorbike or a car, drawn small. */
export function VehicleIcon({ partner, className = 'h-5 w-5' }: { partner: Pick<RidePartner, 'vehicle'>; className?: string }) {
  const Icon = partner.vehicle === 'BIKE' ? Bike : Car;
  return <Icon className={`shrink-0 ${className}`} aria-hidden="true" />;
}

/** "Bykea", "Bykea or inDrive", "A, B or C". */
const anyOf = (names: string[]): string => (names.length <= 1 ? (names[0] ?? '') : t('{names} or {last}', { names: names.slice(0, -1).join(', '), last: names[names.length - 1]! }));

/**
 * Says plainly that no real ride company is involved. Shown on every screen
 * that names one, so nobody can take the demo for a real booking. `names`
 * are the companies the simulation stands in for, as the API names them.
 */
export function SimulatedRides({ names = [], className = '' }: { names?: string[]; className?: string }) {
  const unique = [...new Set(names)];
  return (
    <p className={`text-sm text-slate-600 ${className}`}>
      {rich('{demo} The ride companies are simulated. No real ride is booked, no driver is sent, and PCBB has no agreement with {names}.', {
        demo: <strong className="font-semibold text-slate-800">{t('Demo.')}</strong>,
        names: unique.length > 0 ? anyOf(unique) : t('any ride company'),
      })}
    </p>
  );
}

/** The same, for the fruit shops. */
export function SimulatedShops({ className = '' }: { className?: string }) {
  return (
    <p className={`text-sm text-slate-600 ${className}`}>
      {rich('{demo} The partner shops are made up. No real shop gives out these gifts.', { demo: <strong className="font-semibold text-slate-800">{t('Demo.')}</strong> })}
    </p>
  );
}

// ------------------------------------------------------------ Progress line

const STEPS: { status: RideStatus; label: string }[] = [
  { status: 'BOOKED', label: msg('Booked') },
  { status: 'DRIVER_ASSIGNED', label: msg('Driver found') },
  { status: 'ARRIVED', label: msg('Driver at pickup') },
  { status: 'ON_TRIP', label: msg('On the way') },
  { status: 'COMPLETED', label: msg('Arrived') },
];

/** Booked, driver found, driver at pickup, on the way, arrived: which are done, and which one is next. */
export function RideProgress({ ride }: { ride: Pick<RideDetail, 'events' | 'status'> }) {
  const reached = (status: RideStatus) => ride.events.find((event) => event.status === status);
  const next = ride.status === 'CANCELLED' ? -1 : STEPS.findIndex((step) => !reached(step.status));
  return (
    <ol className="grid gap-4 sm:grid-cols-5" aria-label={t('Progress of this ride')}>
      {STEPS.map((step, index) => {
        const event = reached(step.status);
        const isNext = index === next;
        return (
          <li key={step.status} aria-current={isNext ? 'step' : undefined} className="flex gap-3 sm:block">
            <div className="flex items-center gap-3" aria-hidden="true">
              <span
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 text-sm font-bold ${
                  event ? 'border-green-700 bg-green-700 text-white' : isNext ? 'border-brand-700 bg-white text-brand-700' : 'border-slate-300 bg-white text-slate-500'
                }`}
              >
                {event ? <Check className="h-5 w-5" strokeWidth={3} /> : index + 1}
              </span>
              {index < STEPS.length - 1 && <span className={`hidden h-0.5 flex-1 rounded-full sm:block ${event ? 'bg-green-700' : 'bg-slate-200'}`} />}
            </div>
            <div className="sm:mt-2">
              <p className={`font-semibold ${event || isNext ? 'text-slate-900' : 'text-slate-500'}`}>
                {t(step.label)}
                <span className="sr-only">{' '}{event ? t('(done)') : isNext ? t('(next)') : t('(not yet)')}</span>
              </p>
              {event && <p className="text-sm text-slate-600">{formatDateTime(event.at)}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Where a ride starts and where it ends, one under the other. Used on the
 * booking form (it fills in as the donor chooses) and on the ride's own page.
 */
export function TripRoute({ toCentre, doorstep, centre }: { toCentre: boolean; doorstep: string; centre: { name: string; address: string } | null }) {
  const home = { icon: House, title: doorstep, note: '' };
  const place = { icon: Building2, title: centre?.name ?? t('Donation centre'), note: centre?.address ?? '' };
  const stops = toCentre ? [home, place] : [place, home];
  return (
    <ol className="space-y-4">
      {stops.map(({ icon: Icon, title, note }, index) => (
        <li key={index} className="flex gap-3">
          <Icon className="mt-0.5 h-5 w-5 shrink-0 text-slate-600" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm text-slate-600">{index === 0 ? t('From') : t('To')}</p>
            <p className="font-medium break-words"><bdi>{title}</bdi></p>
            {note && <p className="text-sm text-slate-700"><bdi>{note}</bdi></p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
