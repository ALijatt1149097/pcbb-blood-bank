// The list of rides. A donor sees their own, with the one under way on top.
// The blood bank sees every donor's, and what the rides have cost.
import { t } from '../lib/i18n';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { Page } from '../api';
import { useAuth } from '../auth';
import { RideChip, SimulatedRides, VehicleIcon } from '../components/care';
import { FilterLinks, Pager } from '../components/supply';
import { Alert, ButtonLink, PageTitle } from '../components/ui';
import { canBookRides, DIRECTION_LABELS, isOpenRide, kilometres, rupees, type RideCounts, type RideSummary } from '../lib/care';
import { formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';

const VIEWS = ['open', 'done', 'all'] as const;
type View = (typeof VIEWS)[number];

/** The rides in a table. Staff get a column for whose ride it is. */
function RideTable({ rides, showDonor, empty }: { rides: RideSummary[]; showDonor: boolean; empty: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-start text-sm">
        <thead className="bg-slate-100 text-slate-700">
          <tr>
            <th scope="col" className="px-4 py-3">{t('Ride')}</th>
            {showDonor && <th scope="col" className="px-4 py-3">{t('Donor')}</th>}
            <th scope="col" className="px-4 py-3">{t('Trip')}</th>
            <th scope="col" className="px-4 py-3">{t('Pickup')}</th>
            <th scope="col" className="px-4 py-3">{t('Status')}</th>
            <th scope="col" className="px-4 py-3 text-end">{t('Paid by PCBB')}</th>
          </tr>
        </thead>
        <tbody>
          {rides.map((ride) => (
            <tr key={ride.id} className="border-t border-slate-200 align-top">
              <td className="px-4 py-3">
                <Link to={`/rides/${ride.id}`} className="whitespace-nowrap font-medium tabular-nums text-blue-800 underline">
                  <bdi>{ride.number}</bdi>
                </Link>
                <span className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-600">
                  <VehicleIcon partner={ride.partner} className="h-3.5 w-3.5" />
                  {t(ride.partner.vehicleLabel)}, <bdi>{ride.partner.name}</bdi>
                </span>
              </td>
              {showDonor && (
                <td className="px-4 py-3">
                  {ride.donor ? (
                    <Link to={`/donors/${ride.donor.id}`} className="text-blue-800 underline">
                      <bdi>{ride.donor.fullName}</bdi>
                    </Link>
                  ) : (
                    '–'
                  )}
                </td>
              )}
              <td className="px-4 py-3">
                {t(DIRECTION_LABELS[ride.direction])}
                <span className="block text-xs text-slate-600">
                  <bdi>{ride.centre.name}</bdi>, <bdi>{kilometres(ride.distanceKm)}</bdi>
                </span>
              </td>
              <td className="whitespace-nowrap px-4 py-3">{formatDateTime(ride.pickupAt)}</td>
              <td className="px-4 py-3">
                <RideChip status={ride.status} />
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-end tabular-nums" dir="ltr">{ride.status === 'CANCELLED' ? '–' : rupees(ride.fareRupees)}</td>
            </tr>
          ))}
          {rides.length === 0 && (
            <tr>
              <td colSpan={showDonor ? 6 : 5} className="px-4 py-8 text-center text-slate-600">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** A donor's own rides: the one under way first, large, then the history. */
function MyRides() {
  const rides = useLoad<Page<RideSummary>>('/rides?pageSize=50');
  if (rides.error) return <Alert>{rides.error}</Alert>;
  if (!rides.data) return <p className="text-slate-600">{t('Loading your rides…')}</p>;
  const current = rides.data.items.find((ride) => isOpenRide(ride.status));
  const earlier = rides.data.items.filter((ride) => ride !== current);

  return (
    <div className="space-y-8">
      {current ? (
        <section aria-labelledby="current-ride" className="rounded-2xl border border-brand-200 bg-white p-6">
          <h2 id="current-ride" className="text-sm font-semibold uppercase tracking-wide text-brand-700">
            {t('Your ride now')}
          </h2>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xl font-bold">
                {t(DIRECTION_LABELS[current.direction])}, {t(current.partner.vehicleLabel).toLowerCase()}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700">
                <RideChip status={current.status} />
                <span>{t('Pickup {when}', { when: formatDateTime(current.pickupAt) })}</span>
              </p>
            </div>
            <ButtonLink to={`/rides/${current.id}`}>
              {t('Follow this ride')} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </ButtonLink>
          </div>
        </section>
      ) : (
        <section aria-labelledby="no-ride" className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 id="no-ride" className="text-xl font-bold">
            {t('Need a lift to donate?')}
          </h2>
          <p className="mt-1 max-w-2xl text-slate-700">
            {t('PCBB sends a motorbike or a car to your door, takes you to the donation centre and brings you home again. You pay nothing.')}
          </p>
          <div className="mt-4">
            <ButtonLink to="/rides/new">{t('Book a ride')}</ButtonLink>
          </div>
        </section>
      )}

      {earlier.length > 0 && (
        <section aria-labelledby="earlier-rides">
          <h2 id="earlier-rides" className="mb-3 text-lg font-semibold">
            {t('Earlier rides')}
          </h2>
          <RideTable rides={earlier} showDonor={false} empty="" />
        </section>
      )}
      <SimulatedRides names={rides.data.items.map((ride) => ride.partner.name)} />
    </div>
  );
}

/** Every donor's rides, for the blood bank and the auditor. */
function AllRides() {
  const [params, setParams] = useSearchParams();
  const view = (VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as View) : 'all';
  const page = Number(params.get('page') ?? 1);
  const list = useLoad<Page<RideSummary>>(`/rides?view=${view}&page=${page}`);
  const counts = useLoad<RideCounts>('/rides/summary');
  const empty: Record<View, string> = {
    open: t('No ride is under way right now.'),
    done: t('No ride is finished yet.'),
    all: t('No rides have been booked yet.'),
  };

  return (
    <>
      {counts.data && (
        <dl className="mb-6 flex flex-wrap gap-x-12 gap-y-4">
          {(
            [
              [t('On the road now'), String(counts.data.open)],
              [t('Finished this month'), String(counts.data.completedThisMonth)],
              [t('Paid for rides this month'), rupees(counts.data.spentThisMonthRupees)],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-slate-600">{label}</dt>
              <dd className="text-3xl font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <FilterLinks
        label={t('Which rides to show')}
        options={[
          { value: 'all', label: t('All') },
          { value: 'open', label: t('Under way'), count: counts.data?.open },
          { value: 'done', label: t('Finished') },
        ]}
        current={view}
        onChange={(value) => setParams(value === 'all' ? {} : { view: value })}
      />
      <div className="mt-4">
        {list.error && <Alert>{list.error}</Alert>}
        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {list.data.total === 1 ? t('1 ride.') : t('{n} rides.', { n: list.data.total })}
            </p>
            <RideTable rides={list.data.items} showDonor empty={empty[view]} />
            <Pager
              page={page}
              total={list.data.total}
              pageSize={list.data.pageSize}
              onChange={(next) => setParams({ ...(view === 'all' ? {} : { view }), page: String(next) })}
            />
            <SimulatedRides names={list.data.items.map((ride) => ride.partner.name)} className="mt-4" />
          </>
        )}
      </div>
    </>
  );
}

export function Rides() {
  const { user } = useAuth();
  if (!user) return null;
  const isDonor = user.role === 'DONOR';
  return (
    <>
      <PageTitle title={isDonor ? t('Rides') : t('Donor rides')} />
      <p className="-mt-3 mb-6 max-w-3xl text-slate-700">
        {isDonor
          ? t('A free ride to the donation centre and back home. PCBB pays the fare.')
          : canBookRides(user.role)
            ? t('Free rides that bring donors to a centre and take them home. To book one for a donor at the counter, open the donor and choose “Book a ride”.')
            : t('Free rides that bring donors to a centre and take them home, with what each one cost.')}
      </p>
      {isDonor ? <MyRides /> : <AllRides />}
    </>
  );
}
