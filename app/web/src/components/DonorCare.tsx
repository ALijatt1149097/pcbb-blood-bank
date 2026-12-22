// Rides and gifts where a donor is already looking: two lines on the donor's
// own first screen, and a short card on the page staff see for a donor.
import { Link } from 'react-router-dom';
import { ArrowRight, Bike, Gift as GiftIcon, type LucideIcon } from 'lucide-react';
import type { Page } from '../api';
import { canBookRides, DIRECTION_LABELS, RIDE_STATUS_LABELS, type GiftList, type IssuedGift, type RideSummary } from '../lib/care';
import { formatDate, formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { t } from '../lib/i18n';
import { GiftChip, RideChip } from './care';
import { ButtonLink, Card } from './ui';
import type { Role } from '../api';

function Row({ to, icon: Icon, title, note, action }: { to: string; icon: LucideIcon; title: string; note: string; action: string }) {
  return (
    <li>
      <Link to={to} className="group flex items-center gap-4 px-5 py-4 hover:bg-slate-50">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <span className="flex-1">
          <span className="block font-semibold text-slate-900">{title}</span>
          <span className="block text-sm text-slate-700">{note}</span>
        </span>
        <span className="hidden items-center gap-1 whitespace-nowrap text-sm font-semibold text-blue-800 group-hover:underline sm:flex">
          {action} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </Link>
    </li>
  );
}

/** On the donor's own first screen: the ride under way, if any, and gifts waiting. */
export function MyCare() {
  const rides = useLoad<Page<RideSummary>>('/rides?view=open&pageSize=1');
  const gifts = useLoad<GiftList>('/gifts?view=ready&pageSize=1');
  const ride = rides.data?.items[0];
  const waiting = gifts.data?.total ?? 0;
  return (
    <section aria-labelledby="care-title">
      <h2 id="care-title" className="sr-only">
        {t('Rides and gifts')}
      </h2>
      <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
        {ride ? (
          <Row
            to={`/rides/${ride.id}`}
            icon={Bike}
            title={t('Your ride: {status}', { status: t(RIDE_STATUS_LABELS[ride.status]).toLowerCase() })}
            note={t('{direction}, pickup {time}', { direction: t(DIRECTION_LABELS[ride.direction]), time: formatDateTime(ride.pickupAt) })}
            action={t('Follow it')}
          />
        ) : (
          <Row to="/rides" icon={Bike} title={t('A free ride to donate')} note={t('To the donation centre and back home. PCBB pays.')} action={t('Rides')} />
        )}
        <Row
          to="/gifts"
          icon={GiftIcon}
          title={waiting === 0 ? t('Thank-you gifts') : waiting === 1 ? t('1 thank-you gift is waiting for you') : t('{n} thank-you gifts are waiting for you', { n: waiting })}
          note={waiting > 0 ? t('Collect it at a partner fruit shop with your code.') : t('A fruit basket after every donation.')}
          action={t('Gifts')}
        />
      </ul>
    </section>
  );
}

/** On the page staff see for one donor: the latest ride and gift, and the way to book a ride for them. */
export function DonorCareCard({ donorId, role }: { donorId: string; role: Role }) {
  const rides = useLoad<Page<RideSummary>>(`/rides?donorId=${encodeURIComponent(donorId)}&pageSize=1`);
  const gifts = useLoad<GiftList>(`/gifts?donorId=${encodeURIComponent(donorId)}&pageSize=1`);
  const ride = rides.data?.items[0];
  const gift = gifts.data?.items[0];
  return (
    <Card title={t('Rides and gifts')}>
      <dl className="space-y-3 text-sm">
        <div>
          <dt className="text-slate-600">{t('Latest ride')}</dt>
          <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-medium">
            {ride ? (
              <>
                <Link to={`/rides/${ride.id}`} className="tabular-nums text-blue-800 underline">
                  {ride.number}
                </Link>
                <span>{t(DIRECTION_LABELS[ride.direction]).toLowerCase()}</span>
                <RideChip status={ride.status} />
              </>
            ) : (
              t('None yet')
            )}
          </dd>
        </div>
        <div>
          <dt className="text-slate-600">{t('Latest thank-you gift')}</dt>
          <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-medium">
            {gift ? (
              <>
                <span className="tabular-nums">{gift.number}</span>
                <GiftChip state={gift.state} />
                <span className="font-normal text-slate-700">
                  {gift.state === 'READY' ? t('collect by {date}', { date: formatDate(gift.expiresOn) }) : gift.state === 'COLLECTED' ? formatDate(gift.collectedAt) : ''}
                </span>
              </>
            ) : (
              t('None yet')
            )}
          </dd>
        </div>
      </dl>
      {canBookRides(role) && (
        <div className="mt-4">
          <ButtonLink to={`/rides/new?donor=${encodeURIComponent(donorId)}`} variant="secondary">
            {t('Book a ride')}
          </ButtonLink>
        </div>
      )}
    </Card>
  );
}

/**
 * Shown to staff straight after a donation is recorded. For a donor without
 * an online account the code appears here, this once, to be written on the
 * thank-you card. For a donor with an account it is in their account, and
 * staff are not shown it at all.
 */
export function IssuedGiftNote({ gift }: { gift: IssuedGift }) {
  if (!gift.code) {
    return (
      <div className="rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-900" role="status">
        <strong>{t('Thank-you gift issued.')}</strong>{' '}
        {t('A {gift} is waiting in the donor\'s account under “Gifts”, to collect by {date}.', { gift: t(gift.label).toLowerCase(), date: formatDate(gift.expiresOn) })}
      </div>
    );
  }
  return (
    <div className="rounded-xl border-2 border-dashed border-amber-500 bg-amber-50 p-4" role="status">
      <p className="text-sm font-semibold text-amber-950">{t('Thank-you gift code for the donor')}</p>
      <p className="my-2 select-all break-words font-mono text-xl font-bold tracking-wider text-slate-900" data-testid="issued-gift-code">
        {gift.code}
      </p>
      <p className="text-sm text-amber-950">
        {t('Write it on the thank-you card now. It is shown only this once. The donor collects a {gift} with it at a partner fruit shop by {date}.', {
          gift: t(gift.label).toLowerCase(),
          date: formatDate(gift.expiresOn),
        })}
      </p>
    </div>
  );
}
